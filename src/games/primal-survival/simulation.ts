import type { StorageLike } from "../../shared/storage.ts";
import {
  ALL_DINO_STATS,
  ALL_PLAYER_STATS,
  ALL_RESOURCE_IDS,
  ARTIFACTS_REQUIRED,
  BLUEPRINT_SPECS,
  CRAFT_RECIPES,
  DAY_MINUTES,
  DEATH_BEACON_DURATION_SECONDS,
  DINO_SPECIES_SPECS,
  HOTBAR_SLOT_COUNT,
  INITIAL_TIME_MINUTES,
  ISLAND_BOUNDARY_RADIUS,
  MAX_PITCH_RAD,
  MAX_WATERSKIN_CHARGES,
  MIN_PITCH_RAD,
  MINUTES_PER_REAL_SECOND,
  NODE_RESPAWN_SECONDS,
  OBELISK_POS,
  PLAYER_EYE_HEIGHT,
  PLAYER_SPAWN,
  RESOURCE_META,
  RESOURCE_WEIGHTS,
  SNAP_GRID_SIZE,
  WATER_Y,
  getDayPhase,
  getXpToNextLevel,
} from "./constants.ts";
import {
  hasSavedRun as hasStoredRun,
  loadSavedRun,
  saveRun,
  type PrimalSaveData,
  type SavedStructureRecord,
  type SavedTamedDinoRecord,
} from "./storage.ts";
import {
  CAMPFIRE_COOK_SECONDS,
  PLAYER_COOKED_MEAT_SPOIL_SECONDS,
  computeDinoMaxStats,
  computeInventoryWeight,
  computeModularBuildCosts,
  computeModularSnapPose,
  computeSaddleDamageMultiplier,
  computeUnderwaterVerticalStep,
  consumeNextFuelItem,
  createSpoilageState,
  evaluateShelterStatus,
  formatDinoStatGainLabel,
  getDinoXpToNextLevel,
  getStructureMaxWeight,
  isBurnableStationKind,
  isContainerStructureKind,
  isModularStructureKind,
  pushOutFromOrientedWall,
  stepFoodSpoilage,
  stepOxygenVital,
  stepStationProcessing,
  transferInventoryItem,
  type SpoilageState,
} from "./survivalSystems.ts";
import type {
  ActiveContainerSnapshot,
  ActiveJournalBannerSnapshot,
  ActiveOverlay,
  BeaconTier,
  BlueprintId,
  CameraViewMode,
  CodexTab,
  ContextPromptSnapshot,
  CraftRecipeId,
  DayPhase,
  DinoAiState,
  DinoSnapshot,
  DinoSpeciesId,
  DinoStance,
  DinoStatKey,
  DroppedSpearSnapshot,
  FieldJournalSnapshot,
  FootstepGait,
  FootstepSurface,
  GameMode,
  HarvestFeedItem,
  HotbarSlotSnapshot,
  MountFootstepWeight,
  PlayerStatKey,
  PrimalSnapshot,
  ProjectileKind,
  ProjectileSnapshot,
  ResourceId,
  ResourceNodeKind,
  ResourceNodeSnapshot,
  SimEvent,
  SimInputFrame,
  StegoPlateMode,
  StructureKind,
  StructureSnapshot,
  StructureTier,
  SupplyBeaconSnapshot,
  ToastSnapshot,
  ToolTierId,
  Vec3State,
  WeatherKind,
  WhistleOrder,
  WhistleWheelOption,
} from "./types.ts";
import {
  ARTIFACT_CAVE_SPEC,
  FIELD_JOURNALS,
  SUPPLY_BEACON_PADS,
  computeIslandBoundaryPush,
  generateInitialDinos,
  generateInitialResourceNodes,
  getResourceColliderRadius,
  isWaterAt,
  sampleBiome,
  sampleTerrainHeight,
  sampleTerrainSlope,
} from "./worldData.ts";

interface MutableDino {
  id: string;
  species: DinoSpeciesId;
  name: string;
  level: number;
  colorVariant: number;
  x: number;
  y: number;
  z: number;
  vy: number;
  yaw: number;
  speed: number;
  homeX: number;
  homeZ: number;
  hp: number;
  maxHp: number;
  torpor: number;
  maxTorpor: number;
  stamina: number;
  maxStamina: number;
  tameProgress: number;
  tamed: boolean;
  saddled: boolean;
  aiState: DinoAiState;
  whistleOrder: WhistleOrder;
  preAttackOrder: "follow" | "stay";
  stance: DinoStance;
  tameEffectiveness: number;
  hungerProgress: number;
  bolaTimer: number;
  bolaImmunityTimer: number;
  carcassRemaining: number;
  carcassDecayTimer: number;
  isBoss: boolean;
  attackTimer: number;
  attackCooldown: number;
  specialCooldown: number;
  roarPulse: number;
  feedCooldown: number;
  wanderTimer: number;
  wanderTargetX: number;
  wanderTargetZ: number;
  aggroTimer: number;
  respawnTimer: number;
  chargeTimer: number;
  xp: number;
  statPoints: number;
  statLevels: Record<DinoStatKey, number>;
  maxWeight: number;
  saddleArmor: number;
  flying: boolean;
  plateMode: StegoPlateMode;
  bleedTimer: number;
  bleedTickTimer: number;
  slowTimer: number;
  inventory: Partial<Record<ResourceId, number>>;
  spoilage: SpoilageState;
  metaVersion: number;
  cachedMetaVersion: number;
  cachedSnapshot: DinoSnapshot | null;
}

interface MutableNode {
  id: string;
  kind: ResourceNodeKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  hp: number;
  maxHp: number;
  depleted: boolean;
  respawnTimer: number;
  hitShake: number;
}

interface MutableStructure {
  id: string;
  kind: StructureKind;
  tier: StructureTier;
  x: number;
  y: number;
  z: number;
  yaw: number;
  lit: boolean;
  doorOpen: boolean;
  fuelSeconds: number;
  maxFuelSeconds: number;
  pendingCharcoalFromFuel: boolean;
  processProgress: number;
  inventory: Partial<Record<ResourceId, number>>;
  spoilage: SpoilageState;
}

interface MutableBeacon {
  id: string;
  tier: BeaconTier;
  x: number;
  z: number;
  groundY: number;
  currentY: number;
  landed: boolean;
  looted: boolean;
}

interface MutableProjectile {
  id: string;
  kind: ProjectileKind;
  fromPlayer: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  damage: number;
  torporDamage: number;
}

interface MutableDroppedSpear {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

interface MutableHarvestFeedItem {
  id: number;
  text: string;
  color: string;
  remaining: number;
}

const GRAVITY = 24;
const WALK_SPEED = 5.4;
const SPRINT_SPEED = 8.8;
const SWIM_SPEED = 3.6;
const CROUCH_EYE_HEIGHT = 1.1;
const JUMP_IMPULSE = 8.4;
const PLAYER_BASE_MAX_HP = 100;
const PLAYER_BASE_MAX_STAMINA = 100;
const PLAYER_BASE_MAX_OXYGEN = 100;
const PLAYER_BASE_MAX_WEIGHT = 220;
const PLAYER_MAX_FOOD = 100;
const PLAYER_MAX_WATER = 100;
const PLAYER_MAX_TORPOR = 100;
const PLAYER_KO_TORPOR_THRESHOLD = 50;
const ATTACK_SWING_DURATION = 0.34;
const BEACON_START_OFFSET_Y = 58;
const BEACON_DESCENT_SPEED = 4.8;
const INITIAL_BLUEPRINT_POINTS = 6;
const BP_PER_LEVEL = 5;
const PLAYER_COLLIDER_RADIUS = 0.45;
const OBELISK_COLLIDER_RADIUS = 3.4;
const CAMPFIRE_COLLIDER_RADIUS = 0.52;
const STORAGE_BOX_COLLIDER_RADIUS = 0.85;
const STATION_COLLIDER_RADIUS = 0.9;
const THATCH_HUT_COLLIDER_RADIUS = 1.85;
const WOOD_SHELTER_COLLIDER_RADIUS = 2.15;
const MAX_PROJECTILES = 32;
const MAX_DROPPED_SPEARS = 16;
const MAX_HARVEST_FEED = 5;
const HARVEST_FEED_DURATION = 3.5;
const CARCASS_DECAY_SECONDS = 45;
const TAME_HUNGER_REFILL_SECONDS = 2.2;
const BOLA_SNARE_SECONDS = 20;
const BOLA_IMMUNITY_SECONDS = 30;
const BLEED_TICK_INTERVAL = 0.5;
const FALL_DAMAGE_THRESHOLD_M = 5.5;
const FALL_DAMAGE_PER_METER = 8;
const FIELD_JOURNAL_XP_BOOST_SECONDS = 180;
const FIELD_JOURNAL_BANNER_SECONDS = 9;
const CAMPFIRE_STARTER_FUEL_SECONDS = 180;
const CAMPFIRE_MAX_FUEL_SECONDS = 360;
const FORGE_MAX_FUEL_SECONDS = 360;
const BOSS_NAME = "Alpha Rex Obelisk Guardian";
const BOSS_MAX_HP = 2600;
const BOSS_LEVEL = 45;
const BOSS_ATTACK_DAMAGE = 155;
const BOSS_ROAR_INTERVAL_SECONDS = 14;
const BOSS_ROAR_RADIUS = 14;
const BOSS_ROAR_DAMAGE = 12;
const BOSS_ROAR_STAMINA_DRAIN = 8;
const ARTIFACT_CAVE_RESPAWN_SECONDS = 240;
const MEGALODON_MIN_WATER_DEPTH = 1.2;

const ARTIFACT_CAVE_GEOM = (() => {
  const ex = ARTIFACT_CAVE_SPEC.entranceX;
  const ez = ARTIFACT_CAVE_SPEC.entranceZ;
  const dx = ARTIFACT_CAVE_SPEC.pedestalX - ex;
  const dz = ARTIFACT_CAVE_SPEC.pedestalZ - ez;
  const len = Math.hypot(dx, dz) || 1;
  const fx = dx / len;
  const fz = dz / len;
  const rx = -fz;
  const rz = fx;
  // Matches worldBuilder.ts basalt pillars + intermediate wall seam fillers (leaving SE entrance open)
  const localCircles: readonly {
    readonly along: number;
    readonly side: number;
    readonly rad: number;
  }[] = [
    { along: 0, side: -3.2, rad: 1.9 },
    { along: 0, side: 3.2, rad: 1.9 },
    { along: 2.0, side: -3.85, rad: 1.95 },
    { along: 2.0, side: 3.85, rad: 1.95 },
    { along: 4.0, side: -4.4, rad: 2.2 },
    { along: 4.0, side: 4.4, rad: 2.2 },
    { along: 6.3, side: -4.75, rad: 2.25 },
    { along: 6.3, side: 4.75, rad: 2.25 },
    { along: 8.6, side: -5.0, rad: 2.4 },
    { along: 8.6, side: 5.0, rad: 2.4 },
    { along: 10.8, side: -4.3, rad: 2.35 },
    { along: 10.8, side: 4.3, rad: 2.35 },
    { along: 13.0, side: -3.4, rad: 2.4 },
    { along: 13.0, side: 3.4, rad: 2.4 },
    { along: 14.0, side: -1.8, rad: 2.45 },
    { along: 14.0, side: 1.8, rad: 2.45 },
    { along: 14.6, side: 0, rad: 3.1 },
  ];
  const colliders = localCircles.map((c) => ({
    x: ex + fx * c.along + rx * c.side,
    z: ez + fz * c.along + rz * c.side,
    radius: c.rad,
  }));
  return {
    ex,
    ez,
    fx,
    fz,
    rx,
    rz,
    centerX: ex + fx * 7.2,
    centerZ: ez + fz * 7.2,
    colliders,
  } as const;
})();

function isInsideArtifactCave(x: number, z: number): boolean {
  const dx = x - ARTIFACT_CAVE_GEOM.ex;
  const dz = z - ARTIFACT_CAVE_GEOM.ez;
  const along = dx * ARTIFACT_CAVE_GEOM.fx + dz * ARTIFACT_CAVE_GEOM.fz;
  const side = dx * ARTIFACT_CAVE_GEOM.rx + dz * ARTIFACT_CAVE_GEOM.rz;
  return along >= 1.2 && along <= 13.6 && Math.abs(side) <= 4.6;
}

const BOLA_ELIGIBLE_SPECIES = new Set<DinoSpeciesId>([
  "dodo",
  "parasaur",
  "dilophosaur",
  "raptor",
  "pteranodon",
]);
const BEACON_TIER_ROTATION: readonly BeaconTier[] = ["white", "green", "blue", "gold"];
const STRUCTURE_TIER_CYCLE: readonly StructureTier[] = ["thatch", "wood", "stone"];
const STEGO_PLATE_CYCLE: readonly StegoPlateMode[] = ["hardened", "heavy", "sharpened"];

const STAT_LABELS: Readonly<Record<PlayerStatKey, string>> = {
  health: "Health (+20 Max HP)",
  stamina: "Stamina (+20 Max Stamina)",
  oxygen: "Oxygen (+20 Max O₂, +8% Swim)",
  weight: "Weight (+35 Max Weight)",
  melee: "Melee (+12% Damage & Yield)",
};

const DINO_STAT_LABELS: Readonly<Record<DinoStatKey, string>> = {
  health: "Health",
  stamina: "Stamina",
  weight: "Weight",
  melee: "Melee",
};

const DURABLE_TOOLS: readonly ToolTierId[] = [
  "stone-pick",
  "metal-pick",
  "stone-hatchet",
  "metal-hatchet",
  "pike",
  "wooden-club",
  "slingshot",
  "tranq-bow",
  "crossbow",
  "torch",
];

const PLACEABLE_STRUCTURE_KINDS = new Set<StructureKind>([
  "campfire",
  "thatch-hut",
  "storage-box",
  "wood-shelter",
  "mortar-pestle",
  "refining-forge",
  "smithy",
  "foundation",
  "wall",
  "doorframe",
  "roof",
]);

const EMPTY_STRUCTURES: readonly StructureSnapshot[] = [];
const EMPTY_BEACONS: readonly SupplyBeaconSnapshot[] = [];
const EMPTY_PROJECTILES: readonly ProjectileSnapshot[] = [];
const EMPTY_DROPPED_SPEARS: readonly DroppedSpearSnapshot[] = [];
const EMPTY_HARVEST_FEED: readonly HarvestFeedItem[] = [];
const EMPTY_BLUEPRINTS: readonly BlueprintId[] = [];

function isDinoSnapshotCurrent(d: MutableDino, s: DinoSnapshot): boolean {
  return (
    d.cachedMetaVersion === d.metaVersion &&
    s.id === d.id &&
    s.species === d.species &&
    s.name === d.name &&
    s.level === d.level &&
    s.colorVariant === d.colorVariant &&
    s.x === d.x &&
    s.y === d.y &&
    s.z === d.z &&
    s.yaw === d.yaw &&
    s.speed === d.speed &&
    s.hp === d.hp &&
    s.maxHp === d.maxHp &&
    s.torpor === d.torpor &&
    s.maxTorpor === d.maxTorpor &&
    s.stamina === d.stamina &&
    s.maxStamina === d.maxStamina &&
    s.tameProgress === d.tameProgress &&
    s.tamed === d.tamed &&
    s.saddled === d.saddled &&
    s.aiState === d.aiState &&
    s.whistleOrder === d.whistleOrder &&
    s.attackTimer === d.attackTimer &&
    s.roarPulse === d.roarPulse &&
    s.feedCooldown === d.feedCooldown &&
    s.stance === d.stance &&
    s.tameEffectiveness === d.tameEffectiveness &&
    s.hungerProgress === d.hungerProgress &&
    s.bolaTimer === d.bolaTimer &&
    s.carcassRemaining === d.carcassRemaining &&
    s.isBoss === d.isBoss &&
    s.xp === d.xp &&
    s.statPoints === d.statPoints &&
    s.maxWeight === d.maxWeight &&
    s.saddleArmor === d.saddleArmor &&
    s.flying === d.flying &&
    s.plateMode === d.plateMode &&
    s.bleedTimer === d.bleedTimer
  );
}

function buildDinoSnapshot(d: MutableDino): DinoSnapshot {
  const spec = DINO_SPECIES_SPECS[d.species];
  const weight = computeInventoryWeight(d.inventory, spec.metalWeightMult ?? 1);
  return {
    id: d.id,
    species: d.species,
    name: d.name,
    level: d.level,
    diet: spec.diet,
    colorVariant: d.colorVariant,
    x: d.x,
    y: d.y,
    z: d.z,
    yaw: d.yaw,
    speed: d.speed,
    hp: d.hp,
    maxHp: d.maxHp,
    torpor: d.torpor,
    maxTorpor: d.maxTorpor,
    stamina: d.stamina,
    maxStamina: d.maxStamina,
    tameProgress: d.tameProgress,
    tamed: d.tamed,
    saddled: d.saddled,
    rideable: spec.rideable,
    aiState: d.aiState,
    whistleOrder: d.whistleOrder,
    attackTimer: d.attackTimer,
    roarPulse: d.roarPulse,
    feedCooldown: d.feedCooldown,
    stance: d.stance,
    tameEffectiveness: d.tameEffectiveness,
    hungerProgress: d.hungerProgress,
    bolaTimer: d.bolaTimer,
    carcassRemaining: d.carcassRemaining,
    isBoss: d.isBoss,
    xp: d.xp,
    xpToNext: getDinoXpToNextLevel(d.level),
    statPoints: d.statPoints,
    statLevels: { ...d.statLevels },
    weight,
    maxWeight: d.maxWeight,
    saddleArmor: d.saddleArmor,
    passiveTameable: Boolean(spec.passiveTameable),
    flying: d.flying,
    aquatic: Boolean(spec.aquatic),
    plateMode: d.plateMode,
    bleedTimer: d.bleedTimer,
    inventory: { ...d.inventory },
  };
}

function pushOutFromObstacle(
  pos: { x: number; z: number },
  ox: number,
  oz: number,
  obstacleRadius: number,
  entityRadius: number,
): void {
  const minDist = obstacleRadius + entityRadius;
  const dx = pos.x - ox;
  const dz = pos.z - oz;
  const distSq = dx * dx + dz * dz;
  if (distSq >= minDist * minDist) {
    return;
  }
  if (distSq < 1e-6) {
    pos.z = oz - minDist;
    return;
  }
  const dist = Math.sqrt(distSq);
  const scale = minDist / dist;
  pos.x = ox + dx * scale;
  pos.z = oz + dz * scale;
}

function getStructureColliderRadius(kind: StructureKind): number {
  switch (kind) {
    case "campfire":
      return CAMPFIRE_COLLIDER_RADIUS;
    case "storage-box":
      return STORAGE_BOX_COLLIDER_RADIUS;
    case "mortar-pestle":
    case "refining-forge":
    case "smithy":
      return STATION_COLLIDER_RADIUS;
    case "thatch-hut":
      return THATCH_HUT_COLLIDER_RADIUS;
    case "wood-shelter":
      return WOOD_SHELTER_COLLIDER_RADIUS;
    default:
      return 0;
  }
}

function getStructureLabel(kind: StructureKind): string {
  switch (kind) {
    case "campfire":
      return "Campfire";
    case "thatch-hut":
      return "Thatch Hut";
    case "storage-box":
      return "Storage Box";
    case "wood-shelter":
      return "Wood Shelter";
    case "mortar-pestle":
      return "Mortar & Pestle";
    case "refining-forge":
      return "Refining Forge";
    case "smithy":
      return "Smithy";
    case "foundation":
      return "Foundation";
    case "wall":
      return "Wall";
    case "doorframe":
      return "Doorframe";
    case "roof":
      return "Roof";
  }
}

function extractTrailingNumericId(id: string): number {
  const match = /-(\d+)$/.exec(id);
  if (!match?.[1]) {
    return 0;
  }
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function createEmptyResources(): Record<ResourceId, number> {
  return {
    thatch: 0,
    wood: 0,
    stone: 0,
    flint: 0,
    fiber: 0,
    sweetberry: 0,
    drowsyberry: 0,
    rawMeat: 0,
    cookedMeat: 0,
    spoiledMeat: 0,
    hide: 0,
    sedative: 0,
    charcoal: 0,
    flintpowder: 0,
    gunpowder: 0,
    metalOre: 0,
    metalIngot: 0,
    silicaPearl: 0,
    artifact: 0,
  };
}

function createEmptyStatLevels(): Record<PlayerStatKey, number> {
  return {
    health: 0,
    stamina: 0,
    oxygen: 0,
    weight: 0,
    melee: 0,
  };
}

function createEmptyDinoStatLevels(): Record<DinoStatKey, number> {
  return {
    health: 0,
    stamina: 0,
    weight: 0,
    melee: 0,
  };
}

function createDefaultToolDurability(): Record<ToolTierId, number> {
  return {
    fists: 100,
    "stone-pick": 100,
    "metal-pick": 100,
    "stone-hatchet": 100,
    "metal-hatchet": 100,
    "wooden-spear": 100,
    pike: 100,
    "wooden-club": 100,
    slingshot: 100,
    "tranq-bow": 100,
    crossbow: 100,
    torch: 100,
    food: 100,
    bola: 100,
  };
}

function clamp(value: number, min: number, max: number, fallback = min): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, value));
}

function wrapAngle(angle: number): number {
  if (!Number.isFinite(angle)) {
    return 0;
  }
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function lerpAngle(current: number, target: number, t: number): number {
  const diff = wrapAngle(target - current);
  return wrapAngle(current + diff * clamp(t, 0, 1));
}

export function createIdleSimInput(): SimInputFrame {
  return {
    moveX: 0,
    moveY: 0,
    lookYawDelta: 0,
    lookPitchDelta: 0,
    sprint: false,
    jumpPressed: false,
    primaryHeld: false,
    primaryPressed: false,
    secondaryHeld: false,
    secondaryPressed: false,
    interactPressed: false,
    mountOrSedativePressed: false,
    hotbarDelta: 0,
    whistlePressed: false,
  };
}

/**
 * Pure headless simulation for Primal Survival (`primal-survival`).
 * Zero DOM/WebGL/Babylon dependencies; deterministic and fully testable in Vitest.
 */
export class PrimalSimulation {
  private readonly storage: StorageLike | null | undefined;
  private cachedHasSavedRun: boolean;
  private cachedNodeSnapshots: readonly ResourceNodeSnapshot[] | null = null;
  private cachedResourcesSnapshot: Readonly<Record<ResourceId, number>> | null = null;
  private cachedHotbarSnapshot: readonly HotbarSlotSnapshot[] | null = null;
  private cachedStructureSnapshots: readonly StructureSnapshot[] | null = null;
  private cachedBeaconSnapshots: readonly SupplyBeaconSnapshot[] | null = null;
  private cachedHarvestFeedSnapshot: readonly HarvestFeedItem[] | null = null;
  private cachedUnlockedBlueprintsSnapshot: readonly BlueprintId[] | null = null;
  private cachedProjectileSnapshots: readonly ProjectileSnapshot[] | null = null;
  private cachedDroppedSpearSnapshots: readonly DroppedSpearSnapshot[] | null = null;
  private cachedFieldJournalSnapshots: readonly FieldJournalSnapshot[] | null = null;
  private cachedDinoSnapshots: readonly DinoSnapshot[] | null = null;
  private readonly scratchCollisionPos = { x: 0, z: 0 };
  private readonly scratchSepPos = { x: 0, z: 0 };
  private readonly scratchFormationSlot = { slotIndex: 0, slotCount: 0 };
  private worldRevision = 1;
  private mode: GameMode = "title";
  private activeOverlay: ActiveOverlay = "none";
  private codexTab: CodexTab = "craft";
  private codexSelection = 0;

  private day = 1;
  private timeMinutes = INITIAL_TIME_MINUTES;
  private lastDayPhase: DayPhase = getDayPhase(INITIAL_TIME_MINUTES);
  private weather: WeatherKind = "clear";
  private weatherTimer = 120;
  private weatherLocked = false;
  private rainWaterskinTimer = 0;

  private playerX: number = PLAYER_SPAWN.x;
  private playerY = 0;
  private playerZ: number = PLAYER_SPAWN.z;
  private playerVy = 0;
  private playerKnockVx = 0;
  private playerKnockVz = 0;
  private playerYaw = 0;
  private playerPitch = 0;
  private onGround = true;
  private wasAirborne = false;
  private airbornePeakY = 0;
  private inWater = false;
  private underwater = false;
  private crouching = false;
  private sheltered = false;
  private hasHomeShelter = false;
  private nearFire = false;
  private sprinting = false;
  private footstepAccum = 0;
  private shiverCooldown = 0;

  private hp = PLAYER_BASE_MAX_HP;
  private stamina = PLAYER_BASE_MAX_STAMINA;
  private food = PLAYER_MAX_FOOD;
  private water = PLAYER_MAX_WATER;
  private oxygen = PLAYER_BASE_MAX_OXYGEN;
  private torpor = 0;
  private isUnconscious = false;
  private temperatureC = 24;
  private venomTimer = 0;
  private playerBleedTimer = 0;

  private level = 1;
  private xp = 0;
  private xpBoostTimer = 0;
  private blueprintPoints = INITIAL_BLUEPRINT_POINTS;
  private statPoints = 0;
  private statLevels: Record<PlayerStatKey, number> = createEmptyStatLevels();

  private hasHideArmor = false;
  private hasFlakArmor = false;
  private hasParasaurSaddle = false;
  private hasApexSaddle = false;
  private hasPick = false;
  private hasMetalPick = false;
  private hasHatchet = false;
  private hasMetalHatchet = false;
  private hasPike = false;
  private hasTorch = false;
  private hasClub = false;
  private hasSlingshot = false;
  private hasTranqBow = false;
  private hasCrossbow = false;
  private hasWaterskin = false;
  private waterskinCharges = 0;
  private spearCount = 0;
  private tranqArrowCount = 0;
  private bolaCount = 0;
  private toolDurability: Record<ToolTierId, number> = createDefaultToolDurability();

  private selectedSlot = 0;
  private mountedDinoId: string | null = null;
  private swingProgress = 0;
  private attackCooldown = 0;
  private awakeningProgress = 1;
  private hurtFlash = 0;
  private cameraView: CameraViewMode = "first-person";

  private placementKind: StructureKind | null = null;
  private placementPos: Vec3State | null = null;
  private placementValid = false;
  private placementSnapped = false;
  private placementTier: StructureTier = "thatch";
  private placementPaidTier: StructureTier = "thatch";
  private placementYawOffset = 0;
  private placementChargedCosts: Readonly<Partial<Record<ResourceId, number>>> | null = null;

  private resources: Record<ResourceId, number> = createEmptyResources();
  private playerSpoilage: SpoilageState = createSpoilageState();
  private unlockedBlueprints = new Set<BlueprintId>();
  private discoveredJournalIds = new Set<string>();
  private activeJournalBanner: {
    id: string;
    title: string;
    author: string;
    excerpt: string;
    remaining: number;
  } | null = null;
  private artifactCaveReady = true;
  private artifactCaveRespawn = 0;

  private dinos: MutableDino[] = [];
  private nodes: MutableNode[] = [];
  private structures: MutableStructure[] = [];
  private beacons: MutableBeacon[] = [];
  private projectiles: MutableProjectile[] = [];
  private droppedSpears: MutableDroppedSpear[] = [];
  private lootedBeaconIds = new Set<string>();
  private beaconCycleIndex = 0;

  private activeContainerId: string | null = null;
  private bossGuardianId: string | null = null;
  private bossDefeated = false;

  private deathBeacon: {
    x: number;
    y: number;
    z: number;
    active: boolean;
    remainingSeconds: number;
    dropped: Record<ResourceId, number>;
  } = {
    x: 0,
    y: 0,
    z: 0,
    active: false,
    remainingSeconds: 0,
    dropped: createEmptyResources(),
  };

  private focusedDinoId: string | null = null;
  private prompt: ContextPromptSnapshot = {
    kind: "none",
    title: "",
    primaryLabel: "",
    secondaryLabel: null,
    targetId: null,
  };
  private whistleMode: WhistleOrder = "follow";
  private whistleWheelSelection: WhistleWheelOption = "follow";
  private whistleMoveTarget: Vec3State | null = null;
  private whistleTargetDinoId: string | null = null;
  private toast: { text: string; tone: ToastSnapshot["tone"]; remaining: number } | null = null;
  private harvestFeed: MutableHarvestFeedItem[] = [];
  private nextFeedId = 1;
  private sandboxContinued = false;
  private beaconSpawnTimer = 6;
  private nextEntityId = 1;
  private prngState = 0x51a7f319;

  private stats = {
    dinosTamed: 0,
    dinosDefeated: 0,
    structuresBuilt: 0,
    beaconsLooted: 0,
    deaths: 0,
  };

  private readonly pendingEvents: SimEvent[] = [];

  constructor(storage?: StorageLike | null) {
    this.storage = storage;
    this.cachedHasSavedRun = hasStoredRun(this.storage);
    this.resetWorldState("title");
  }

  getMode(): GameMode {
    return this.mode;
  }

  getActiveOverlay(): ActiveOverlay {
    return this.activeOverlay;
  }

  getSelectedSlot(): number {
    return this.selectedSlot;
  }

  getCodexTab(): CodexTab {
    return this.codexTab;
  }

  getCodexSelection(): number {
    return this.codexSelection;
  }

  getPlacementKind(): StructureKind | null {
    return this.placementKind;
  }

  getMountedDinoId(): string | null {
    return this.mountedDinoId;
  }

  getHasSavedRun(): boolean {
    return this.cachedHasSavedRun;
  }

  private getPlayerEyeHeight(): number {
    return this.crouching ? CROUCH_EYE_HEIGHT : PLAYER_EYE_HEIGHT;
  }

  private getPlayerMaxHp(): number {
    return PLAYER_BASE_MAX_HP + this.statLevels.health * 20;
  }

  private getPlayerMaxStamina(): number {
    return PLAYER_BASE_MAX_STAMINA + this.statLevels.stamina * 20;
  }

  private getPlayerMaxOxygen(): number {
    return PLAYER_BASE_MAX_OXYGEN + this.statLevels.oxygen * 20;
  }

  private getStorageBoxWeightBonus(): number {
    let boxes = 0;
    for (const st of this.structures) {
      if (st.kind === "storage-box") {
        boxes += 1;
      }
    }
    return Math.min(240, boxes * 80);
  }

  private getPlayerMaxWeight(): number {
    return PLAYER_BASE_MAX_WEIGHT + this.statLevels.weight * 35 + this.getStorageBoxWeightBonus();
  }

  private computePlayerWeight(): number {
    return computeInventoryWeight(this.resources, 1);
  }

  private isPlayerEncumbered(): boolean {
    return this.computePlayerWeight() / this.getPlayerMaxWeight() >= 0.85;
  }

  private isPlayerOverweight(): boolean {
    return this.computePlayerWeight() >= this.getPlayerMaxWeight();
  }

  private isPlayerInjured(): boolean {
    return this.hp / this.getPlayerMaxHp() < 0.3;
  }

  private getMeleeMultiplier(): number {
    return 1 + this.statLevels.melee * 0.12;
  }

  private getSwimSpeed(): number {
    return SWIM_SPEED * (1 + this.statLevels.oxygen * 0.08);
  }

  private getDinoAttackDamage(dino: MutableDino): number {
    if (dino.isBoss) {
      return BOSS_ATTACK_DAMAGE;
    }
    const spec = DINO_SPECIES_SPECS[dino.species];
    const stats = computeDinoMaxStats(dino.species, dino.level, dino.statLevels);
    let scaled = spec.attackDamage * (1 + (dino.level - 1) * 0.04) * stats.meleeMult;
    if (dino.species === "stego" && dino.plateMode === "sharpened") {
      scaled *= 1.35;
    }
    if (!dino.tamed) {
      if (dino.species === "carno") {
        scaled *= 0.68;
      } else if (dino.species === "trex") {
        scaled *= 0.63;
      }
    }
    return scaled;
  }

  private invalidateAllSnapshotCaches(): void {
    this.cachedNodeSnapshots = null;
    this.cachedResourcesSnapshot = null;
    this.cachedHotbarSnapshot = null;
    this.cachedStructureSnapshots = null;
    this.cachedBeaconSnapshots = null;
    this.cachedHarvestFeedSnapshot = null;
    this.cachedUnlockedBlueprintsSnapshot = null;
    this.cachedProjectileSnapshots = null;
    this.cachedDroppedSpearSnapshots = null;
    this.cachedFieldJournalSnapshots = null;
    this.cachedDinoSnapshots = null;
  }

  private invalidateResources(): void {
    this.cachedResourcesSnapshot = null;
    this.cachedHotbarSnapshot = null;
  }

  private invalidateHotbar(): void {
    this.cachedHotbarSnapshot = null;
  }

  private invalidateStructures(): void {
    this.cachedStructureSnapshots = null;
  }

  private invalidateBeacons(): void {
    this.cachedBeaconSnapshots = null;
  }

  private invalidateHarvestFeed(): void {
    this.cachedHarvestFeedSnapshot = null;
  }

  private invalidateUnlockedBlueprints(): void {
    this.cachedUnlockedBlueprintsSnapshot = null;
  }

  private invalidateProjectiles(): void {
    this.cachedProjectileSnapshots = null;
  }

  private invalidateDroppedSpears(): void {
    this.cachedDroppedSpearSnapshots = null;
  }

  private invalidateFieldJournals(): void {
    this.cachedFieldJournalSnapshots = null;
  }

  private pushProjectile(proj: MutableProjectile): void {
    if (this.projectiles.length >= MAX_PROJECTILES) {
      this.projectiles.shift();
    }
    this.projectiles.push(proj);
    this.invalidateProjectiles();
  }

  private pushDroppedSpear(spear: MutableDroppedSpear): void {
    if (this.droppedSpears.length >= MAX_DROPPED_SPEARS) {
      this.droppedSpears.shift();
    }
    this.droppedSpears.push(spear);
    this.invalidateDroppedSpears();
  }

  private pushHarvestFeed(resource: ResourceId, amount: number): void {
    if (amount <= 0) {
      return;
    }
    const meta = RESOURCE_META[resource];
    this.harvestFeed.push({
      id: this.nextFeedId++,
      text: `+${String(amount)} ${meta.label}`,
      color: meta.color,
      remaining: HARVEST_FEED_DURATION,
    });
    while (this.harvestFeed.length > MAX_HARVEST_FEED) {
      this.harvestFeed.shift();
    }
    this.invalidateHarvestFeed();
  }

  private nextRandom(): number {
    this.prngState = (this.prngState * 1664525 + 1013904223) >>> 0;
    return this.prngState / 4294967296;
  }

  private emit(event: SimEvent): void {
    this.pendingEvents.push(event);
  }

  private showToast(text: string, tone: ToastSnapshot["tone"] = "info", duration = 3.2): void {
    this.toast = { text, tone, remaining: duration };
  }

  drainEvents(): readonly SimEvent[] {
    if (this.pendingEvents.length === 0) {
      return [];
    }
    const copy = this.pendingEvents.slice();
    this.pendingEvents.length = 0;
    return copy;
  }

  private resetWorldState(targetMode: GameMode): void {
    this.worldRevision += 1;
    this.mode = targetMode;
    this.activeOverlay = "none";
    this.codexTab = "craft";
    this.codexSelection = 0;

    this.day = 1;
    this.timeMinutes = INITIAL_TIME_MINUTES;
    this.lastDayPhase = getDayPhase(INITIAL_TIME_MINUTES);
    this.weather = "clear";
    this.weatherTimer = 120;
    this.weatherLocked = false;
    this.rainWaterskinTimer = 0;

    this.playerX = PLAYER_SPAWN.x;
    this.playerZ = PLAYER_SPAWN.z;
    this.playerY = sampleTerrainHeight(this.playerX, this.playerZ);
    this.playerVy = 0;
    this.playerKnockVx = 0;
    this.playerKnockVz = 0;
    this.playerYaw = 0;
    this.playerPitch = 0;
    this.onGround = true;
    this.wasAirborne = false;
    this.airbornePeakY = this.playerY;
    this.inWater = isWaterAt(this.playerX, this.playerZ);
    this.underwater = false;
    this.crouching = false;
    this.sheltered = false;
    this.hasHomeShelter = false;
    this.nearFire = false;
    this.sprinting = false;
    this.footstepAccum = 0;
    this.shiverCooldown = 0;

    this.statPoints = 0;
    this.statLevels = createEmptyStatLevels();
    this.hp = PLAYER_BASE_MAX_HP;
    this.stamina = PLAYER_BASE_MAX_STAMINA;
    this.food = PLAYER_MAX_FOOD;
    this.water = PLAYER_MAX_WATER;
    this.oxygen = PLAYER_BASE_MAX_OXYGEN;
    this.torpor = 0;
    this.isUnconscious = false;
    this.temperatureC = 24;
    this.venomTimer = 0;
    this.playerBleedTimer = 0;

    this.level = 1;
    this.xp = 0;
    this.xpBoostTimer = 0;
    this.blueprintPoints = INITIAL_BLUEPRINT_POINTS;

    this.hasHideArmor = false;
    this.hasFlakArmor = false;
    this.hasParasaurSaddle = false;
    this.hasApexSaddle = false;
    this.hasPick = false;
    this.hasMetalPick = false;
    this.hasHatchet = false;
    this.hasMetalHatchet = false;
    this.hasPike = false;
    this.hasTorch = false;
    this.hasClub = false;
    this.hasSlingshot = false;
    this.hasTranqBow = false;
    this.hasCrossbow = false;
    this.hasWaterskin = false;
    this.waterskinCharges = 0;
    this.spearCount = 0;
    this.tranqArrowCount = 0;
    this.bolaCount = 0;
    this.toolDurability = createDefaultToolDurability();

    this.selectedSlot = 0;
    this.mountedDinoId = null;
    this.swingProgress = 0;
    this.attackCooldown = 0;
    this.awakeningProgress = targetMode === "playing" ? 1 : 0;
    this.hurtFlash = 0;
    this.cameraView = "first-person";
    this.placementKind = null;
    this.placementPos = null;
    this.placementValid = false;
    this.placementSnapped = false;
    this.placementTier = "thatch";
    this.placementPaidTier = "thatch";
    this.placementYawOffset = 0;
    this.placementChargedCosts = null;

    this.resources = createEmptyResources();
    this.playerSpoilage = createSpoilageState();
    this.unlockedBlueprints.clear();
    this.discoveredJournalIds.clear();
    this.activeJournalBanner = null;
    this.artifactCaveReady = true;
    this.artifactCaveRespawn = 0;
    this.structures = [];
    this.beacons = [];
    this.projectiles = [];
    this.droppedSpears = [];
    this.lootedBeaconIds.clear();
    this.beaconCycleIndex = 0;
    this.activeContainerId = null;
    this.bossGuardianId = null;
    this.bossDefeated = false;
    this.deathBeacon = {
      x: 0,
      y: 0,
      z: 0,
      active: false,
      remainingSeconds: 0,
      dropped: createEmptyResources(),
    };
    this.whistleMode = "follow";
    this.whistleWheelSelection = "follow";
    this.whistleMoveTarget = null;
    this.whistleTargetDinoId = null;
    this.toast = null;
    this.harvestFeed = [];
    this.nextFeedId = 1;
    this.sandboxContinued = false;
    this.beaconSpawnTimer = 6;
    this.nextEntityId = 1;
    this.prngState = 0x51a7f319;
    this.stats = {
      dinosTamed: 0,
      dinosDefeated: 0,
      structuresBuilt: 0,
      beaconsLooted: 0,
      deaths: 0,
    };

    this.nodes = generateInitialResourceNodes().map((spec) => ({
      ...spec,
      hp: spec.maxHp,
      depleted: false,
      respawnTimer: 0,
      hitShake: 0,
    }));

    this.dinos = generateInitialDinos().map((spec) => this.createDinoFromSpawn(spec));
    // Subterranean Artifact Cave guardians
    this.dinos.push(
      this.createDinoFromSpawn({
        id: "dino-cave-dilo",
        species: "dilophosaur",
        name: "Cave Dilophosaur",
        level: 20,
        colorVariant: 2,
        x: ARTIFACT_CAVE_SPEC.entranceX - 3,
        z: ARTIFACT_CAVE_SPEC.entranceZ + 3,
        yaw: 0.7,
      }),
      this.createDinoFromSpawn({
        id: "dino-cave-raptor",
        species: "raptor",
        name: "Cave Raptor",
        level: 26,
        colorVariant: 1,
        x: ARTIFACT_CAVE_SPEC.pedestalX + 2.5,
        z: ARTIFACT_CAVE_SPEC.pedestalZ - 2.5,
        yaw: 2.3,
      }),
    );

    this.invalidateAllSnapshotCaches();
    this.pendingEvents.length = 0;
    this.refreshEnvironmentAndPrompts();
  }

  private createDinoFromSpawn(spec: {
    readonly id: string;
    readonly species: DinoSpeciesId;
    readonly name: string;
    readonly level: number;
    readonly colorVariant: number;
    readonly x: number;
    readonly z: number;
    readonly yaw: number;
    readonly isBoss?: boolean;
    readonly maxHpOverride?: number;
  }): MutableDino {
    const def = DINO_SPECIES_SPECS[spec.species];
    const statLevels = createEmptyDinoStatLevels();
    const computed = computeDinoMaxStats(spec.species, spec.level, statLevels);
    const maxHp = spec.maxHpOverride ?? computed.maxHp;
    const maxTorpor = Math.round(def.baseTorpor * (1 + (spec.level - 1) * 0.025));
    const groundY = sampleTerrainHeight(spec.x, spec.z);
    const spawnY = def.aquatic
      ? Math.max(groundY + 0.5, Math.min(WATER_Y - 1.1, WATER_Y - 1.5))
      : groundY;
    return {
      id: spec.id,
      species: spec.species,
      name: spec.name,
      level: spec.level,
      colorVariant: spec.colorVariant % 4,
      x: spec.x,
      y: spawnY,
      z: spec.z,
      vy: 0,
      yaw: spec.yaw,
      speed: 0,
      homeX: spec.x,
      homeZ: spec.z,
      hp: maxHp,
      maxHp,
      torpor: 0,
      maxTorpor,
      stamina: computed.maxStamina,
      maxStamina: computed.maxStamina,
      tameProgress: 0,
      tamed: false,
      saddled: false,
      aiState: "idle",
      whistleOrder: "follow",
      preAttackOrder: "follow",
      stance: "neutral",
      tameEffectiveness: 100,
      hungerProgress: 1,
      bolaTimer: 0,
      bolaImmunityTimer: 0,
      carcassRemaining: 0,
      carcassDecayTimer: 0,
      isBoss: Boolean(spec.isBoss),
      attackTimer: 0,
      attackCooldown: 0,
      specialCooldown: 0,
      roarPulse: 0,
      feedCooldown: 0,
      wanderTimer: 2 + this.nextRandom() * 3,
      wanderTargetX: spec.x,
      wanderTargetZ: spec.z,
      aggroTimer: 0,
      respawnTimer: 0,
      chargeTimer: 0,
      xp: 0,
      statPoints: 0,
      statLevels,
      maxWeight: computed.maxWeight,
      saddleArmor: 0,
      flying: false,
      plateMode: "hardened",
      bleedTimer: 0,
      bleedTickTimer: 0,
      slowTimer: 0,
      inventory: {},
      spoilage: createSpoilageState(),
      metaVersion: 1,
      cachedMetaVersion: 0,
      cachedSnapshot: null,
    };
  }

  // ============================================================================
  // Lifecycle, Save / Load & Overlays
  // ============================================================================

  startNewRun(): void {
    this.resetWorldState("playing");
    this.showToast(
      "You awaken on Primeval Isle. Inspect your Wrist Codex, then punch a palm or pick stones!",
      "info",
      4.5,
    );
  }

  resetRun(): void {
    this.startNewRun();
  }

  continueSavedRun(): boolean {
    const saved = loadSavedRun(this.storage);
    if (!saved) {
      this.cachedHasSavedRun = false;
      return false;
    }
    this.cachedHasSavedRun = true;
    this.resetWorldState("playing");
    this.awakeningProgress = 0;
    this.day = saved.day;
    this.timeMinutes = saved.timeMinutes;
    this.lastDayPhase = getDayPhase(this.timeMinutes);
    this.weather = saved.weather ?? "clear";
    this.bossDefeated = Boolean(saved.bossDefeated);

    this.statPoints = saved.player.statPoints ?? 0;
    const savedStatLevels = saved.player.statLevels;
    if (savedStatLevels) {
      for (const key of ALL_PLAYER_STATS) {
        this.statLevels[key] = savedStatLevels[key];
      }
    }

    this.playerX = saved.player.x;
    this.playerZ = saved.player.z;
    const groundY = sampleTerrainHeight(this.playerX, this.playerZ);
    const minY = groundY <= WATER_Y - 0.85 ? groundY + 0.35 : Math.max(groundY, WATER_Y - 0.65);
    this.playerY = Math.max(saved.player.y, minY);
    this.airbornePeakY = this.playerY;
    this.wasAirborne = false;
    this.inWater = isWaterAt(this.playerX, this.playerZ);
    this.underwater = groundY <= WATER_Y - 0.85 && this.playerY <= WATER_Y - 1.2;
    this.playerYaw = saved.player.yaw;
    this.playerPitch = saved.player.pitch;
    this.hp = clamp(saved.player.hp, 1, this.getPlayerMaxHp());
    this.stamina = clamp(saved.player.stamina, 0, this.getPlayerMaxStamina());
    this.food = clamp(saved.player.food, 0, PLAYER_MAX_FOOD);
    this.water = clamp(saved.player.water, 0, PLAYER_MAX_WATER);
    this.oxygen = clamp(
      saved.player.oxygen ?? this.getPlayerMaxOxygen(),
      0,
      this.getPlayerMaxOxygen(),
    );
    this.torpor = clamp(saved.player.torpor ?? 0, 0, PLAYER_MAX_TORPOR);
    this.isUnconscious = this.torpor >= PLAYER_KO_TORPOR_THRESHOLD;
    this.cameraView = saved.player.cameraView ?? "first-person";
    this.xpBoostTimer = clamp(saved.player.xpBoostTimer ?? 0, 0, 1800);
    this.level = saved.player.level;
    this.xp = saved.player.xp;
    this.blueprintPoints = saved.player.blueprintPoints;
    this.hasHideArmor = saved.player.hasHideArmor;
    this.hasFlakArmor = Boolean(saved.player.hasFlakArmor);
    this.hasParasaurSaddle = saved.player.hasParasaurSaddle;
    this.hasApexSaddle = saved.player.hasApexSaddle;
    this.selectedSlot = clamp(saved.player.selectedSlot, 0, HOTBAR_SLOT_COUNT - 1, 0);
    this.hasPick = saved.player.hasPick;
    this.hasMetalPick = Boolean(saved.player.hasMetalPick);
    this.hasHatchet = saved.player.hasHatchet;
    this.hasMetalHatchet = Boolean(saved.player.hasMetalHatchet);
    this.hasPike = Boolean(saved.player.hasPike);
    this.hasTorch = saved.player.hasTorch;
    this.hasClub = saved.player.hasClub;
    this.hasSlingshot = saved.player.hasSlingshot;
    this.hasTranqBow = saved.player.hasTranqBow;
    this.hasCrossbow = Boolean(saved.player.hasCrossbow);
    this.hasWaterskin = Boolean(saved.player.hasWaterskin);
    this.waterskinCharges = this.hasWaterskin
      ? clamp(saved.player.waterskinCharges ?? 0, 0, MAX_WATERSKIN_CHARGES, 0)
      : 0;
    this.spearCount = saved.player.spearCount;
    this.tranqArrowCount = saved.player.tranqArrowCount;
    this.bolaCount = saved.player.bolaCount ?? 0;
    this.toolDurability = createDefaultToolDurability();
    if (saved.player.toolDurability) {
      for (const tool of DURABLE_TOOLS) {
        const dur = saved.player.toolDurability[tool];
        if (dur !== undefined) {
          this.toolDurability[tool] = clamp(dur, 0, 100, 100);
        }
      }
    }

    this.resources = createEmptyResources();
    for (const key of ALL_RESOURCE_IDS) {
      this.resources[key] = saved.resources[key];
    }
    if (saved.player.cookedMeatSpoilTimer !== undefined && this.resources.cookedMeat > 0) {
      this.playerSpoilage.cookedMeatTimer = clamp(
        saved.player.cookedMeatSpoilTimer,
        0,
        PLAYER_COOKED_MEAT_SPOIL_SECONDS,
        0,
      );
    }
    for (const blueprint of saved.unlockedBlueprints) {
      this.unlockedBlueprints.add(blueprint);
    }
    if (saved.discoveredJournalIds) {
      for (const journalId of saved.discoveredJournalIds) {
        this.discoveredJournalIds.add(journalId);
      }
    }
    this.structures = saved.structures.map((s) => {
      const canBurn = isBurnableStationKind(s.kind);
      const maxFuel =
        s.kind === "campfire"
          ? CAMPFIRE_MAX_FUEL_SECONDS
          : s.kind === "refining-forge"
            ? FORGE_MAX_FUEL_SECONDS
            : 0;
      const defaultFuel =
        s.kind === "campfire" && s.lit && s.fuelSeconds === undefined
          ? CAMPFIRE_STARTER_FUEL_SECONDS
          : 0;
      return {
        id: s.id,
        kind: s.kind,
        tier: s.tier ?? (s.kind === "wood-shelter" ? "wood" : "thatch"),
        x: s.x,
        y: s.y,
        z: s.z,
        yaw: s.yaw,
        lit: canBurn ? s.lit : false,
        doorOpen: s.kind === "doorframe" ? Boolean(s.doorOpen) : false,
        fuelSeconds: canBurn ? (s.fuelSeconds ?? defaultFuel) : 0,
        maxFuelSeconds: maxFuel,
        pendingCharcoalFromFuel: canBurn ? Boolean(s.pendingCharcoalFromFuel) : false,
        processProgress: 0,
        inventory: s.inventory ? { ...s.inventory } : {},
        spoilage: createSpoilageState(),
      };
    });
    this.lootedBeaconIds = new Set(saved.lootedBeaconIds);
    if (saved.deathBeacon) {
      const restoredDropped = createEmptyResources();
      for (const key of ALL_RESOURCE_IDS) {
        restoredDropped[key] = saved.deathBeacon.dropped[key];
      }
      this.deathBeacon = {
        x: saved.deathBeacon.x,
        y: saved.deathBeacon.y,
        z: saved.deathBeacon.z,
        active: true,
        remainingSeconds: saved.deathBeacon.remainingSeconds ?? DEATH_BEACON_DURATION_SECONDS,
        dropped: restoredDropped,
      };
    }
    this.whistleMode = saved.whistleMode;
    this.sandboxContinued = saved.sandboxContinued;
    this.stats = { ...saved.stats };

    for (const savedDino of saved.tamedDinos) {
      const existing = this.dinos.find((d) => d.id === savedDino.id);
      if (existing) {
        this.applySavedDino(existing, savedDino);
      } else {
        const created = this.createDinoFromSpawn({
          id: savedDino.id,
          species: savedDino.species,
          name: savedDino.name,
          level: savedDino.level,
          colorVariant: savedDino.colorVariant,
          x: savedDino.x,
          z: savedDino.z,
          yaw: savedDino.yaw,
        });
        this.applySavedDino(created, savedDino);
        this.dinos.push(created);
      }
    }

    let maxExistingId = this.nextEntityId - 1;
    for (const st of this.structures) {
      maxExistingId = Math.max(maxExistingId, extractTrailingNumericId(st.id));
    }
    for (const dino of this.dinos) {
      maxExistingId = Math.max(maxExistingId, extractTrailingNumericId(dino.id));
    }
    this.nextEntityId = Math.max(1, maxExistingId + 1);
    this.resolveTamedDinoSeparation(8);
    this.invalidateAllSnapshotCaches();

    this.refreshEnvironmentAndPrompts();
    this.showToast("Island progress restored.", "info", 3.0);
    return true;
  }

  private applySavedDino(dino: MutableDino, saved: SavedTamedDinoRecord): void {
    const spec = DINO_SPECIES_SPECS[dino.species];
    dino.level = saved.level;
    dino.statLevels = createEmptyDinoStatLevels();
    if (saved.statLevels) {
      for (const key of ALL_DINO_STATS) {
        dino.statLevels[key] = saved.statLevels[key];
      }
    }
    const computed = computeDinoMaxStats(dino.species, dino.level, dino.statLevels);
    dino.maxHp = computed.maxHp;
    dino.maxStamina = computed.maxStamina;
    dino.maxWeight = computed.maxWeight;
    dino.x = saved.x;
    dino.z = saved.z;
    const groundY = sampleTerrainHeight(saved.x, saved.z);
    dino.y = spec.aquatic
      ? Math.max(groundY + 0.45, Math.min(WATER_Y - 0.9, groundY + 0.5))
      : Math.max(groundY, WATER_Y - spec.height * 0.4);
    dino.yaw = saved.yaw;
    dino.hp = clamp(saved.hp, 1, dino.maxHp);
    dino.stamina = clamp(saved.stamina, 0, dino.maxStamina);
    dino.tamed = true;
    dino.tameProgress = 100;
    dino.saddled = saved.saddled || this.hasSaddleFor(dino.species);
    dino.saddleArmor = saved.saddleArmor ?? (dino.saddled ? 25 : 0);
    dino.whistleOrder = saved.whistleOrder;
    dino.preAttackOrder = saved.whistleOrder === "stay" ? "stay" : "follow";
    dino.stance = saved.stance ?? "neutral";
    dino.xp = saved.xp ?? 0;
    dino.statPoints = saved.statPoints ?? 0;
    dino.plateMode = saved.plateMode ?? "hardened";
    dino.inventory = saved.inventory ? { ...saved.inventory } : {};
    dino.aiState = saved.whistleOrder === "stay" ? "stay" : "follow";
    dino.metaVersion += 1;
  }

  private findRespawnBed(): MutableStructure | undefined {
    for (let i = this.structures.length - 1; i >= 0; i -= 1) {
      const st = this.structures[i];
      if (st && (st.kind === "wood-shelter" || st.kind === "thatch-hut")) {
        return st;
      }
    }
    return undefined;
  }

  private computeSafeRespawnPoint(): {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  } {
    const bed = this.findRespawnBed();
    const offset = bed?.kind === "wood-shelter" ? 3.8 : 3.4;
    const rawX = bed ? bed.x + Math.sin(bed.yaw) * offset : PLAYER_SPAWN.x;
    const rawZ = bed ? bed.z + Math.cos(bed.yaw) * offset : PLAYER_SPAWN.z;
    const pushed = this.resolveObstacleCollisions(rawX, rawZ, PLAYER_COLLIDER_RADIUS);
    const y = Math.max(sampleTerrainHeight(pushed.x, pushed.z), WATER_Y - 0.65);
    return { x: pushed.x, y, z: pushed.z };
  }

  saveToStorage(): boolean {
    if (this.mode === "title") {
      return false;
    }
    const structures: SavedStructureRecord[] = this.structures.map((s) => ({
      id: s.id,
      kind: s.kind,
      tier: s.tier,
      x: s.x,
      y: s.y,
      z: s.z,
      yaw: s.yaw,
      lit: s.lit,
      doorOpen: s.doorOpen,
      fuelSeconds: Math.round(s.fuelSeconds * 10) / 10,
      ...(s.pendingCharcoalFromFuel ? { pendingCharcoalFromFuel: true } : {}),
      inventory: { ...s.inventory },
    }));
    const tamedDinos: SavedTamedDinoRecord[] = this.dinos
      .filter((d) => d.tamed && d.aiState !== "dead")
      .map((d) => ({
        id: d.id,
        species: d.species,
        name: d.name,
        level: d.level,
        colorVariant: d.colorVariant,
        x: d.x,
        z: d.z,
        yaw: d.yaw,
        hp: d.hp,
        stamina: d.stamina,
        saddled: d.saddled,
        whistleOrder: d.whistleOrder === "stay" ? "stay" : "follow",
        stance: d.stance,
        xp: d.xp,
        statPoints: d.statPoints,
        statLevels: { ...d.statLevels },
        saddleArmor: d.saddleArmor,
        plateMode: d.plateMode,
        inventory: { ...d.inventory },
      }));

    // Refund any unplaced ghost structure materials into the saved resource snapshot
    const savedResources: Record<ResourceId, number> = { ...this.resources };
    if (this.placementKind !== null) {
      const pendingCosts =
        this.placementChargedCosts ??
        computeModularBuildCosts(this.placementKind, this.placementPaidTier);
      for (const [key, qty] of Object.entries(pendingCosts) as [ResourceId, number | undefined][]) {
        if (qty !== undefined) {
          savedResources[key] += qty;
        }
      }
    }

    const isDeadSave = this.mode === "dead";
    const safePoint = isDeadSave
      ? this.computeSafeRespawnPoint()
      : { x: this.playerX, y: this.playerY, z: this.playerZ };

    const savedDurability: Partial<Record<ToolTierId, number>> = {};
    for (const tool of DURABLE_TOOLS) {
      savedDurability[tool] = Math.round(this.toolDurability[tool] * 10) / 10;
    }

    const payload: PrimalSaveData = {
      version: 1,
      day: this.day,
      timeMinutes: this.timeMinutes,
      player: {
        x: safePoint.x,
        y: safePoint.y,
        z: safePoint.z,
        yaw: isDeadSave ? 0 : this.playerYaw,
        pitch: isDeadSave ? 0 : this.playerPitch,
        hp: isDeadSave ? this.getPlayerMaxHp() : Math.max(1, this.hp),
        stamina: isDeadSave ? this.getPlayerMaxStamina() : this.stamina,
        food: isDeadSave ? PLAYER_MAX_FOOD : this.food,
        water: isDeadSave ? PLAYER_MAX_WATER : this.water,
        oxygen: isDeadSave ? this.getPlayerMaxOxygen() : this.oxygen,
        torpor: isDeadSave ? 0 : this.torpor,
        cameraView: this.cameraView,
        xpBoostTimer: Math.round(this.xpBoostTimer * 10) / 10,
        level: this.level,
        xp: this.xp,
        blueprintPoints: this.blueprintPoints,
        statPoints: this.statPoints,
        statLevels: { ...this.statLevels },
        hasHideArmor: this.hasHideArmor,
        hasFlakArmor: this.hasFlakArmor,
        hasParasaurSaddle: this.hasParasaurSaddle,
        hasApexSaddle: this.hasApexSaddle,
        selectedSlot: this.selectedSlot,
        hasPick: this.hasPick,
        hasMetalPick: this.hasMetalPick,
        hasHatchet: this.hasHatchet,
        hasMetalHatchet: this.hasMetalHatchet,
        hasPike: this.hasPike,
        hasTorch: this.hasTorch,
        hasClub: this.hasClub,
        hasSlingshot: this.hasSlingshot,
        hasTranqBow: this.hasTranqBow,
        hasCrossbow: this.hasCrossbow,
        hasWaterskin: this.hasWaterskin,
        waterskinCharges: this.waterskinCharges,
        spearCount: this.spearCount,
        tranqArrowCount: this.tranqArrowCount,
        bolaCount: this.bolaCount,
        toolDurability: savedDurability,
        cookedMeatSpoilTimer: Math.round(this.playerSpoilage.cookedMeatTimer * 10) / 10,
      },
      resources: savedResources,
      unlockedBlueprints: [...this.unlockedBlueprints],
      discoveredJournalIds: [...this.discoveredJournalIds],
      structures,
      tamedDinos,
      lootedBeaconIds: [...this.lootedBeaconIds],
      ...(this.deathBeacon.active
        ? {
            deathBeacon: {
              x: this.deathBeacon.x,
              y: this.deathBeacon.y,
              z: this.deathBeacon.z,
              dropped: { ...this.deathBeacon.dropped },
              remainingSeconds: Math.max(1, Math.round(this.deathBeacon.remainingSeconds)),
            },
          }
        : {}),
      whistleMode: this.whistleMode === "stay" ? "stay" : "follow",
      sandboxContinued: this.sandboxContinued,
      bossDefeated: this.bossDefeated,
      weather: this.weather,
      stats: { ...this.stats },
    };
    const saved = saveRun(payload, this.storage);
    if (saved) {
      this.cachedHasSavedRun = true;
    }
    return saved;
  }

  setMode(mode: GameMode): void {
    this.mode = mode;
    if (mode !== "playing") {
      this.activeOverlay = "none";
      this.activeContainerId = null;
    }
  }

  setPaused(paused: boolean): void {
    if (paused && this.mode === "playing") {
      this.mode = "paused";
      this.activeOverlay = "none";
      this.activeContainerId = null;
      this.saveToStorage();
    } else if (!paused && this.mode === "paused") {
      this.mode = "playing";
    }
  }

  openCodex(tab?: CodexTab): void {
    if (this.mode !== "playing") {
      return;
    }
    this.activeOverlay = "codex";
    if (tab) {
      this.codexTab = tab;
      this.codexSelection = 0;
    }
  }

  closeCodex(): void {
    this.activeOverlay = "none";
    this.activeContainerId = null;
  }

  setCodexTab(tab: CodexTab): void {
    if (this.codexTab !== tab) {
      this.codexTab = tab;
      this.codexSelection = 0;
    }
  }

  setCodexSelection(index: number): void {
    const count = this.getCodexItemCount(this.codexTab);
    if (count <= 0) {
      this.codexSelection = 0;
      return;
    }
    const idx = Number.isFinite(index) ? Math.trunc(index) : 0;
    this.codexSelection = ((idx % count) + count) % count;
  }

  private getCodexItemCount(tab: CodexTab): number {
    if (tab === "craft") {
      return CRAFT_RECIPES.length;
    }
    if (tab === "blueprints") {
      return BLUEPRINT_SPECS.length;
    }
    if (tab === "dinos") {
      let count = 0;
      for (const d of this.dinos) {
        if (d.tamed && d.aiState !== "dead") {
          count += 1;
        }
      }
      return count;
    }
    if (tab === "container") {
      return ALL_RESOURCE_IDS.length;
    }
    return 1;
  }

  // ============================================================================
  // Container Transfer, Whistle Wheel & New Utility Contracts (G1–G10)
  // ============================================================================

  openContainer(containerId: string): boolean {
    if (this.mode !== "playing") {
      return false;
    }
    const structure = this.structures.find(
      (s) => s.id === containerId && isContainerStructureKind(s.kind),
    );
    if (structure) {
      this.activeContainerId = structure.id;
      this.activeOverlay = "codex";
      this.codexTab = "container";
      this.codexSelection = 0;
      return true;
    }
    const dino = this.dinos.find((d) => d.id === containerId && d.tamed && d.aiState !== "dead");
    if (dino) {
      this.activeContainerId = dino.id;
      this.activeOverlay = "codex";
      this.codexTab = "container";
      this.codexSelection = 0;
      return true;
    }
    return false;
  }

  closeContainer(): void {
    this.activeContainerId = null;
    if (this.activeOverlay === "codex" && this.codexTab === "container") {
      this.activeOverlay = "none";
    }
  }

  transferContainerItem(containerId: string, resource: ResourceId, delta: number): boolean {
    const structure = this.structures.find(
      (s) => s.id === containerId && isContainerStructureKind(s.kind),
    );
    if (structure) {
      const moved = transferInventoryItem(
        this.resources,
        structure.inventory,
        resource,
        delta,
        getStructureMaxWeight(structure.kind),
        1,
      );
      if (moved === 0) {
        return false;
      }
      this.invalidateResources();
      this.invalidateStructures();
      return true;
    }

    const dino = this.dinos.find((d) => d.id === containerId && d.tamed && d.aiState !== "dead");
    if (dino) {
      const spec = DINO_SPECIES_SPECS[dino.species];
      const moved = transferInventoryItem(
        this.resources,
        dino.inventory,
        resource,
        delta,
        dino.maxWeight,
        spec.metalWeightMult ?? 1,
      );
      if (moved === 0) {
        return false;
      }
      dino.metaVersion += 1;
      this.invalidateResources();
      return true;
    }
    return false;
  }

  toggleContainerPower(containerId: string): boolean {
    const st = this.structures.find((s) => s.id === containerId && isBurnableStationKind(s.kind));
    if (!st) {
      return false;
    }
    if (st.lit) {
      st.lit = false;
      st.processProgress = 0;
      this.invalidateStructures();
      this.showToast(`${getStructureLabel(st.kind)} extinguished.`, "info", 2.0);
      this.refreshEnvironmentAndPrompts();
      return true;
    }
    if (st.fuelSeconds <= 0) {
      const fuel = consumeNextFuelItem(st.inventory);
      if (!fuel) {
        this.showToast(
          `Add Thatch, Wood, or Flintpowder to light the ${getStructureLabel(st.kind)}!`,
          "warn",
          2.6,
        );
        return false;
      }
      st.fuelSeconds = fuel.seconds;
      st.maxFuelSeconds = Math.max(st.maxFuelSeconds, fuel.seconds);
      st.pendingCharcoalFromFuel = fuel.yieldsCharcoal;
    }
    st.lit = true;
    this.invalidateStructures();
    this.emit({ type: "torch-ignite" });
    this.showToast(`${getStructureLabel(st.kind)} lit!`, "gain", 2.0);
    this.refreshEnvironmentAndPrompts();
    return true;
  }

  allocateDinoStat(dinoId: string, stat: DinoStatKey): boolean {
    const dino = this.dinos.find((d) => d.id === dinoId && d.tamed && d.aiState !== "dead");
    if (!dino || dino.statPoints <= 0) {
      return false;
    }
    const prevMaxHp = dino.maxHp;
    const prevMaxStam = dino.maxStamina;
    dino.statPoints -= 1;
    dino.statLevels[stat] += 1;
    const updated = computeDinoMaxStats(dino.species, dino.level, dino.statLevels);
    dino.maxHp = updated.maxHp;
    dino.maxStamina = updated.maxStamina;
    dino.maxWeight = updated.maxWeight;
    if (stat === "health") {
      dino.hp = Math.min(dino.maxHp, dino.hp + Math.max(0, dino.maxHp - prevMaxHp));
    } else if (stat === "stamina") {
      dino.stamina = Math.min(
        dino.maxStamina,
        dino.stamina + Math.max(0, dino.maxStamina - prevMaxStam),
      );
    }
    dino.metaVersion += 1;
    this.showToast(
      `${dino.name}: Upgraded ${DINO_STAT_LABELS[stat]} (${formatDinoStatGainLabel(dino.species, stat)})!`,
      "level",
      2.4,
    );
    this.saveToStorage();
    return true;
  }

  openWhistleWheel(): void {
    if (this.mode !== "playing") {
      return;
    }
    this.activeOverlay = "whistle-wheel";
  }

  closeWhistleWheel(): void {
    if (this.activeOverlay === "whistle-wheel") {
      this.activeOverlay = "none";
    }
  }

  setWhistleWheelSelection(opt: WhistleWheelOption): void {
    this.whistleWheelSelection = opt;
  }

  private computeAimTerrainDistance(minDist: number, maxDist: number): number {
    if (this.playerPitch < -0.04) {
      const cosPitch = Math.cos(this.playerPitch);
      const dirX = Math.sin(this.playerYaw) * cosPitch;
      const dirY = Math.sin(this.playerPitch);
      const dirZ = Math.cos(this.playerYaw) * cosPitch;
      const eyeY = this.playerY + this.getPlayerEyeHeight();
      for (let d = minDist; d <= maxDist; d += 1.5) {
        const rx = this.playerX + dirX * d;
        const ry = eyeY + dirY * d;
        const rz = this.playerZ + dirZ * d;
        const groundY = Math.max(sampleTerrainHeight(rx, rz), WATER_Y);
        if (ry <= groundY) {
          return clamp(d, minDist, maxDist, 16);
        }
      }
      return maxDist;
    }
    const upwardBoost = clamp(this.playerPitch / 0.5, 0, 1, 0);
    return clamp(16 + upwardBoost * (maxDist - 16), minDist, maxDist, 16);
  }

  executeWhistleOption(opt: WhistleWheelOption, moveToDistance?: number): void {
    this.whistleWheelSelection = opt;
    this.closeWhistleWheel();
    if (opt === "stance-passive" || opt === "stance-neutral" || opt === "stance-aggressive") {
      const stance: DinoStance =
        opt === "stance-passive"
          ? "passive"
          : opt === "stance-aggressive"
            ? "aggressive"
            : "neutral";
      let count = 0;
      for (const dino of this.dinos) {
        if (dino.tamed && dino.aiState !== "dead") {
          dino.stance = stance;
          count += 1;
        }
      }
      this.emit({ type: "whistle", order: this.whistleMode });
      this.showToast(
        count > 0
          ? `Whistled ${String(count)} tame${count > 1 ? "s" : ""}: ${stance.toUpperCase()} stance`
          : `All tames set to ${stance.toUpperCase()} stance`,
        "info",
        2.4,
      );
      return;
    }

    if (opt === "attack-target") {
      const aimed = this.findAimedDino(42, 0.72, true);
      const focused =
        this.focusedDinoId !== null
          ? this.dinos.find((d) => d.id === this.focusedDinoId && !d.tamed && d.aiState !== "dead")
          : null;
      const target = aimed ?? focused ?? null;
      if (!target) {
        this.showToast("Aim at a wild dinosaur to whistle Attack Target!", "warn", 2.4);
        return;
      }
      this.whistleTargetDinoId = target.id;
      this.whistleMoveTarget = null;
      this.whistleMode = "attack-target";
      let count = 0;
      for (const dino of this.dinos) {
        if (dino.tamed && dino.aiState !== "dead" && dino.id !== this.mountedDinoId) {
          if (dino.whistleOrder !== "attack-target") {
            dino.preAttackOrder =
              dino.whistleOrder === "stay" || dino.whistleOrder === "move-to" ? "stay" : "follow";
          }
          dino.whistleOrder = "attack-target";
          dino.aiState = "chase";
          count += 1;
        }
      }
      this.emit({ type: "whistle", order: "attack-target" });
      this.showToast(
        `Whistled Attack Target: ${target.name} (${String(count)} tame${count === 1 ? "" : "s"})`,
        "warn",
        2.6,
      );
      return;
    }

    if (opt === "move-to") {
      const dist =
        moveToDistance !== undefined && Number.isFinite(moveToDistance)
          ? clamp(moveToDistance, 4, 48, 16)
          : this.computeAimTerrainDistance(6, 36);
      const rawX = this.playerX + Math.sin(this.playerYaw) * dist;
      const rawZ = this.playerZ + Math.cos(this.playerYaw) * dist;
      const clamped = computeIslandBoundaryPush(rawX, rawZ);
      const y = Math.max(sampleTerrainHeight(clamped.x, clamped.z), WATER_Y);
      this.whistleMoveTarget = { x: clamped.x, y, z: clamped.z };
      this.whistleTargetDinoId = null;
      this.whistleMode = "move-to";
      let count = 0;
      for (const dino of this.dinos) {
        if (dino.tamed && dino.aiState !== "dead" && dino.id !== this.mountedDinoId) {
          dino.whistleOrder = "move-to";
          dino.preAttackOrder = "stay";
          dino.aiState = "follow";
          count += 1;
        }
      }
      this.emit({ type: "whistle", order: "move-to" });
      this.showToast(
        `Whistled Move To marker (${String(count)} tame${count === 1 ? "" : "s"})`,
        "info",
        2.6,
      );
      return;
    }

    this.whistleAll(opt);
  }

  issueWhistleWheel(opt: WhistleWheelOption): void {
    this.executeWhistleOption(opt);
  }

  canRepairActiveTool(): boolean {
    const tool = this.getActiveTool();
    if (!DURABLE_TOOLS.includes(tool)) {
      return false;
    }
    return this.toolDurability[tool] < 99.5;
  }

  repairActiveTool(): boolean {
    const tool = this.getActiveTool();
    if (!DURABLE_TOOLS.includes(tool)) {
      return false;
    }
    if (this.toolDurability[tool] >= 99.5) {
      this.showToast("Tool is already at full durability.", "info", 1.8);
      return false;
    }
    const isMetal =
      tool === "metal-pick" || tool === "metal-hatchet" || tool === "pike" || tool === "crossbow";
    const cost: Readonly<Partial<Record<ResourceId, number>>> = isMetal
      ? { metalIngot: 1, wood: 1 }
      : { wood: 1, fiber: 1 };
    if (!this.canAffordCosts(cost)) {
      this.showToast(
        isMetal ? "Need 1 Metal Ingot & 1 Wood to repair." : "Need 1 Wood & 1 Fiber to repair.",
        "warn",
        2.2,
      );
      return false;
    }
    this.deductCosts(cost);
    this.toolDurability[tool] = 100;
    this.invalidateHotbar();
    this.showToast("Tool repaired to 100% durability!", "gain", 2.2);
    return true;
  }

  dropResource(resource: ResourceId, qty: number): boolean {
    if (!Number.isFinite(qty) || qty <= 0) {
      return false;
    }
    const amount = Math.min(this.resources[resource], Math.trunc(qty));
    if (amount <= 0) {
      return false;
    }
    this.resources[resource] -= amount;
    this.invalidateResources();
    this.showToast(`Dropped ${String(amount)} ${RESOURCE_META[resource].label}.`, "info", 2.0);
    return true;
  }

  dropHeaviestResource(qty = 5): boolean {
    if (!Number.isFinite(qty) || qty <= 0) {
      return false;
    }
    const dropCount = Math.trunc(qty);
    if (dropCount <= 0) {
      return false;
    }
    let bestKey: ResourceId | null = null;
    let bestShedWeight = 0;
    let bestUnitWeight = -1;
    for (const key of ALL_RESOURCE_IDS) {
      if (key === "artifact") {
        continue;
      }
      const owned = this.resources[key];
      if (owned <= 0) {
        continue;
      }
      const unitWeight = RESOURCE_WEIGHTS[key];
      const shedWeight = Math.min(owned, dropCount) * unitWeight;
      if (
        shedWeight > bestShedWeight ||
        (shedWeight === bestShedWeight && unitWeight > bestUnitWeight)
      ) {
        bestKey = key;
        bestShedWeight = shedWeight;
        bestUnitWeight = unitWeight;
      }
    }
    if (!bestKey) {
      this.showToast("No droppable resources carried.", "info", 1.8);
      return false;
    }
    return this.dropResource(bestKey, dropCount);
  }

  cyclePlacementTier(): StructureTier {
    const idx = STRUCTURE_TIER_CYCLE.indexOf(this.placementTier);
    if (this.placementKind !== null && isModularStructureKind(this.placementKind)) {
      const currentCharged =
        this.placementChargedCosts ??
        computeModularBuildCosts(this.placementKind, this.placementPaidTier);
      for (let offset = 1; offset < STRUCTURE_TIER_CYCLE.length; offset += 1) {
        const candidateTier =
          STRUCTURE_TIER_CYCLE[(idx + offset) % STRUCTURE_TIER_CYCLE.length] ?? "thatch";
        const candidateCosts = computeModularBuildCosts(this.placementKind, candidateTier);
        if (this.canAffordCostsWithRefund(candidateCosts, currentCharged)) {
          this.refundCosts(currentCharged);
          this.deductCosts(candidateCosts);
          this.placementChargedCosts = candidateCosts;
          this.placementPaidTier = candidateTier;
          this.placementTier = candidateTier;
          this.refreshEnvironmentAndPrompts();
          this.showToast(`Building Tier: ${candidateTier.toUpperCase()}`, "info", 1.8);
          return this.placementTier;
        }
      }
      this.showToast(
        `Missing materials to switch from ${this.placementTier.toUpperCase()} tier.`,
        "warn",
        2.2,
      );
      return this.placementTier;
    }

    const nextTier = STRUCTURE_TIER_CYCLE[(idx + 1) % STRUCTURE_TIER_CYCLE.length] ?? "thatch";
    this.placementTier = nextTier;
    this.showToast(`Building Tier: ${nextTier.toUpperCase()}`, "info", 1.8);
    return this.placementTier;
  }

  cycleStegoPlateMode(): StegoPlateMode | null {
    const mount = this.dinos.find(
      (d) => d.id === this.mountedDinoId && d.species === "stego" && d.aiState !== "dead",
    );
    if (!mount) {
      return null;
    }
    const idx = STEGO_PLATE_CYCLE.indexOf(mount.plateMode);
    const nextMode = STEGO_PLATE_CYCLE[(idx + 1) % STEGO_PLATE_CYCLE.length] ?? "hardened";
    mount.plateMode = nextMode;
    mount.roarPulse = 0.7;
    this.emit({ type: "stego-plate-swap", mode: nextMode });
    const desc =
      nextMode === "hardened"
        ? "Hardened (Damage Reduction / Wood)"
        : nextMode === "heavy"
          ? "Heavy (Slow Strike / Thatch)"
          : "Sharpened (Armor Pierce / Berries)";
    this.showToast(`Stego Plates: ${desc}`, "tame", 2.6);
    return nextMode;
  }

  toggleDoor(structureId: string): boolean {
    const st = this.structures.find((s) => s.id === structureId && s.kind === "doorframe");
    if (!st) {
      return false;
    }
    st.doorOpen = !st.doorOpen;
    this.invalidateStructures();
    this.emit({ type: "door-toggle", open: st.doorOpen });
    this.showToast(st.doorOpen ? "Door opened." : "Door closed.", "info", 1.6);
    this.refreshEnvironmentAndPrompts();
    return true;
  }

  setPlayerUnderwaterDebug(submerged: boolean): void {
    if (submerged) {
      const pearl = this.nodes.find((n) => n.kind === "silica-pearl");
      const targetX = pearl ? pearl.x : 0;
      const targetZ = pearl ? pearl.z - 2.0 : -92;
      const clamped = computeIslandBoundaryPush(targetX, targetZ);
      const groundY = sampleTerrainHeight(clamped.x, clamped.z);
      this.mountedDinoId = null;
      this.crouching = false;
      this.playerX = clamped.x;
      this.playerZ = clamped.z;
      this.playerY = Math.max(groundY + 0.65, Math.min(WATER_Y - 1.8, groundY + 1.2));
      this.playerVy = 0;
      this.onGround = false;
      this.inWater = true;
      if (!this.underwater) {
        this.underwater = true;
        this.emit({ type: "water-submerge", submerged: true });
      }
      this.refreshEnvironmentAndPrompts();
      return;
    }

    const groundY = sampleTerrainHeight(this.playerX, this.playerZ);
    this.playerY = Math.max(groundY, WATER_Y - 0.65);
    this.playerVy = 0;
    this.onGround = this.playerY <= groundY + 0.05;
    if (this.underwater) {
      this.underwater = false;
      this.emit({ type: "water-submerge", submerged: false });
    }
    this.refreshEnvironmentAndPrompts();
  }

  discoverFieldJournalDirect(journalId: string): boolean {
    const spec = FIELD_JOURNALS.find((j) => j.id === journalId);
    if (!spec || this.discoveredJournalIds.has(spec.id)) {
      return false;
    }
    this.discoveredJournalIds.add(spec.id);
    this.invalidateFieldJournals();
    this.xpBoostTimer = Math.min(1800, this.xpBoostTimer + FIELD_JOURNAL_XP_BOOST_SECONDS);
    this.activeJournalBanner = {
      id: spec.id,
      title: spec.title,
      author: spec.author,
      excerpt: spec.excerpt,
      remaining: FIELD_JOURNAL_BANNER_SECONDS,
    };
    this.awardXp(100);
    this.emit({ type: "field-journal", journalId: spec.id, title: spec.title });
    this.showToast(`Field Journal Discovered: ${spec.title} (2× XP Boost!)`, "level", 4.0);
    this.saveToStorage();
    this.refreshEnvironmentAndPrompts();
    return true;
  }

  // ============================================================================
  // Progression, Stats, Blueprints, Crafting & Placement
  // ============================================================================

  private awardXp(amount: number): void {
    if (amount <= 0 || this.mode !== "playing") {
      return;
    }
    const boosted = this.xpBoostTimer > 0 ? amount * 2 : amount;
    this.xp += Math.round(boosted);
    let leveled = false;
    while (this.xp >= getXpToNextLevel(this.level)) {
      this.xp -= getXpToNextLevel(this.level);
      this.level += 1;
      this.blueprintPoints += BP_PER_LEVEL;
      this.statPoints += 1;
      this.hp = Math.min(this.getPlayerMaxHp(), this.hp + 25);
      this.stamina = this.getPlayerMaxStamina();
      leveled = true;
    }
    // Share 20% passive XP with mounted or nearby tamed companions
    const shareXp = Math.max(1, Math.round(boosted * 0.2));
    for (const dino of this.dinos) {
      if (
        dino.tamed &&
        dino.aiState !== "dead" &&
        (dino.id === this.mountedDinoId ||
          Math.hypot(dino.x - this.playerX, dino.z - this.playerZ) <= 22)
      ) {
        this.awardDinoXp(dino, shareXp);
      }
    }

    if (leveled) {
      this.awakeningProgress = 0.75;
      this.emit({ type: "level-up", level: this.level });
      this.showToast(
        `Level Up! Survivor Lv ${String(this.level)} (+1 Stat Point, +${String(BP_PER_LEVEL)} BP)`,
        "level",
        3.8,
      );
      this.saveToStorage();
    }
  }

  private awardDinoXp(dino: MutableDino, amount: number): void {
    if (!dino.tamed || dino.aiState === "dead" || amount <= 0) {
      return;
    }
    dino.xp += Math.round(amount);
    let leveled = false;
    while (dino.xp >= getDinoXpToNextLevel(dino.level)) {
      dino.xp -= getDinoXpToNextLevel(dino.level);
      dino.level += 1;
      dino.statPoints += 1;
      const updated = computeDinoMaxStats(dino.species, dino.level, dino.statLevels);
      dino.maxHp = updated.maxHp;
      dino.maxStamina = updated.maxStamina;
      dino.maxWeight = updated.maxWeight;
      dino.hp = Math.min(dino.maxHp, dino.hp + 20);
      leveled = true;
    }
    if (leveled) {
      dino.metaVersion += 1;
      this.showToast(
        `${dino.name} reached Lv ${String(dino.level)}! (+1 Stat Point)`,
        "level",
        3.0,
      );
    }
  }

  allocateStat(stat: PlayerStatKey): boolean {
    if (this.statPoints <= 0) {
      return false;
    }
    this.statPoints -= 1;
    this.statLevels[stat] += 1;
    if (stat === "health") {
      this.hp = Math.min(this.getPlayerMaxHp(), this.hp + 20);
    } else if (stat === "stamina") {
      this.stamina = Math.min(this.getPlayerMaxStamina(), this.stamina + 20);
    } else if (stat === "oxygen") {
      this.oxygen = Math.min(this.getPlayerMaxOxygen(), this.oxygen + 20);
    }
    this.showToast(`Upgraded ${STAT_LABELS[stat]}!`, "level", 2.6);
    this.saveToStorage();
    return true;
  }

  unlockBlueprint(blueprint: BlueprintId): boolean {
    if (this.unlockedBlueprints.has(blueprint)) {
      return false;
    }
    const spec = BLUEPRINT_SPECS.find((e) => e.id === blueprint);
    if (!spec) {
      return false;
    }
    if (this.level < spec.minLevel || this.blueprintPoints < spec.bpCost) {
      this.showToast(
        this.level < spec.minLevel
          ? `Requires Survivor Lv ${String(spec.minLevel)}`
          : `Needs ${String(spec.bpCost)} Blueprint Points`,
        "warn",
      );
      return false;
    }
    this.blueprintPoints -= spec.bpCost;
    this.unlockedBlueprints.add(blueprint);
    this.invalidateUnlockedBlueprints();
    this.emit({ type: "craft-item", recipe: blueprint });
    this.showToast(`Blueprint Learned: ${spec.label}`, "gain");
    return true;
  }

  private canAffordCosts(costs: Readonly<Partial<Record<ResourceId, number>>>): boolean {
    for (const [key, qty] of Object.entries(costs) as [ResourceId, number | undefined][]) {
      if (qty !== undefined && this.resources[key] < qty) {
        return false;
      }
    }
    return true;
  }

  private canAffordCostsWithRefund(
    targetCosts: Readonly<Partial<Record<ResourceId, number>>>,
    refundedCosts: Readonly<Partial<Record<ResourceId, number>>>,
  ): boolean {
    for (const [key, qty] of Object.entries(targetCosts) as [ResourceId, number | undefined][]) {
      if (qty !== undefined && this.resources[key] + (refundedCosts[key] ?? 0) < qty) {
        return false;
      }
    }
    return true;
  }

  private deductCosts(costs: Readonly<Partial<Record<ResourceId, number>>>): void {
    let changed = false;
    for (const [key, qty] of Object.entries(costs) as [ResourceId, number | undefined][]) {
      if (qty !== undefined && qty > 0) {
        this.resources[key] = Math.max(0, this.resources[key] - qty);
        changed = true;
      }
    }
    if (changed) {
      this.invalidateResources();
    }
  }

  private refundCosts(costs: Readonly<Partial<Record<ResourceId, number>>>, ratio = 1): void {
    let changed = false;
    for (const [key, qty] of Object.entries(costs) as [ResourceId, number | undefined][]) {
      if (qty !== undefined) {
        const refunded = ratio >= 1 ? qty : Math.floor(qty * ratio);
        if (refunded > 0) {
          this.resources[key] += refunded;
          changed = true;
        }
      }
    }
    if (changed) {
      this.invalidateResources();
    }
  }

  private findNearbyLitCampfire(): MutableStructure | null {
    const activeSt =
      this.activeContainerId !== null
        ? this.structures.find((s) => s.id === this.activeContainerId)
        : undefined;
    if (activeSt && activeSt.kind === "campfire" && activeSt.lit) {
      return activeSt;
    }
    let best: MutableStructure | null = null;
    let bestDist = 9.0;
    for (const s of this.structures) {
      if (s.kind !== "campfire" || !s.lit) {
        continue;
      }
      const dist = Math.hypot(s.x - this.playerX, s.z - this.playerZ);
      if (dist <= bestDist) {
        bestDist = dist;
        best = s;
      }
    }
    return best;
  }

  private hasNearbyStation(
    station: "campfire" | "mortar-pestle" | "refining-forge" | "smithy",
  ): boolean {
    const activeSt =
      this.activeContainerId !== null
        ? this.structures.find((s) => s.id === this.activeContainerId)
        : undefined;
    if (activeSt && activeSt.kind === station) {
      if (station === "campfire" || station === "refining-forge") {
        if (activeSt.lit) {
          return true;
        }
      } else {
        return true;
      }
    }
    const maxDist = station === "campfire" ? 9.0 : 6.8;
    return this.structures.some((s) => {
      if (s.kind !== station) {
        return false;
      }
      if ((station === "campfire" || station === "refining-forge") && !s.lit) {
        return false;
      }
      return Math.hypot(s.x - this.playerX, s.z - this.playerZ) <= maxDist;
    });
  }

  private isPermanentRecipeOwned(recipeId: CraftRecipeId): boolean {
    switch (recipeId) {
      case "stone-pick":
        return this.hasPick;
      case "metal-pick":
        return this.hasMetalPick;
      case "stone-hatchet":
        return this.hasHatchet;
      case "metal-hatchet":
        return this.hasMetalHatchet;
      case "pike":
        return this.hasPike;
      case "torch":
        return this.hasTorch;
      case "waterskin":
        return this.hasWaterskin;
      case "wooden-club":
        return this.hasClub;
      case "slingshot":
        return this.hasSlingshot;
      case "tranq-bow":
        return this.hasTranqBow;
      case "crossbow":
        return this.hasCrossbow;
      case "hide-armor":
        return this.hasHideArmor;
      case "flak-armor":
        return this.hasFlakArmor;
      case "parasaur-saddle":
        return this.hasParasaurSaddle;
      case "apex-saddle":
        return this.hasApexSaddle;
      default:
        return false;
    }
  }

  craftRecipe(recipeId: CraftRecipeId): boolean {
    const recipe = CRAFT_RECIPES.find((r) => r.id === recipeId);
    if (!recipe) {
      return false;
    }
    if (this.isPermanentRecipeOwned(recipeId)) {
      this.showToast(`${recipe.label} is already owned.`, "info", 2.0);
      return false;
    }
    if (recipe.requiresBlueprint && !this.unlockedBlueprints.has(recipe.requiresBlueprint)) {
      this.showToast("Unlock this Blueprint first in the Blueprints tab.", "warn");
      return false;
    }
    const stationReq = recipe.requiresStation ?? (recipe.requiresCampfire ? "campfire" : undefined);
    if (stationReq && !this.hasNearbyStation(stationReq)) {
      const stationLabel = getStructureLabel(stationReq);
      this.showToast(
        stationReq === "campfire" || stationReq === "refining-forge"
          ? `Stand near a lit ${stationLabel} to craft ${recipe.label}.`
          : `Stand near a ${stationLabel} to craft ${recipe.label}.`,
        "warn",
      );
      return false;
    }

    const isStructure = PLACEABLE_STRUCTURE_KINDS.has(recipeId as StructureKind);
    const effectiveCosts = isStructure
      ? computeModularBuildCosts(recipeId as StructureKind, this.placementTier)
      : recipe.costs;

    if (!this.canAffordCosts(effectiveCosts)) {
      this.showToast(`Missing materials for ${recipe.label}.`, "warn");
      return false;
    }

    if (isStructure) {
      const structureKind = recipeId as StructureKind;
      if (this.placementKind !== null) {
        this.cancelPlacement();
      }
      this.deductCosts(effectiveCosts);
      this.placementKind = structureKind;
      this.placementPaidTier = this.placementTier;
      this.placementChargedCosts = effectiveCosts;
      this.placementYawOffset = 0;
      this.activeOverlay = "none";
      this.activeContainerId = null;
      this.refreshEnvironmentAndPrompts();
      this.showToast(
        `Placing ${recipe.label} — Attack to place, Q/E to rotate, Cancel to refund.`,
        "info",
      );
      return true;
    }

    if (recipeId === "dino-saddle") {
      const targetDino = this.findNearestUnsaddledRideableTame();
      if (!targetDino) {
        this.showToast("No unsaddled or unarmored rideable tamed dino nearby!", "warn", 2.6);
        return false;
      }
      this.deductCosts(effectiveCosts);
      targetDino.saddled = true;
      targetDino.saddleArmor = Math.max(targetDino.saddleArmor, 25);
      targetDino.metaVersion += 1;
      this.invalidateResources();
      this.awardXp(28);
      this.emit({ type: "craft-item", recipe: recipeId });
      this.showToast(`Equipped ${targetDino.name} with +25 Armor Saddle!`, "tame", 3.0);
      this.saveToStorage();
      this.refreshEnvironmentAndPrompts();
      return true;
    }

    if (recipeId === "cook-meat") {
      const campfire = this.findNearbyLitCampfire();
      if (!campfire) {
        this.showToast("Stand near a lit Campfire to cook Raw Meat.", "warn");
        return false;
      }
      if (campfire.fuelSeconds <= 0) {
        const loadedFuel = consumeNextFuelItem(campfire.inventory);
        if (!loadedFuel) {
          campfire.lit = false;
          campfire.processProgress = 0;
          this.invalidateStructures();
          this.showToast("Campfire is out of fuel! Add Thatch, Wood, or Flintpowder.", "warn", 2.6);
          this.refreshEnvironmentAndPrompts();
          return false;
        }
        campfire.fuelSeconds = loadedFuel.seconds;
        campfire.maxFuelSeconds = Math.max(campfire.maxFuelSeconds, loadedFuel.seconds);
        campfire.pendingCharcoalFromFuel = loadedFuel.yieldsCharcoal;
      }
      const fuelBefore = campfire.fuelSeconds;
      campfire.fuelSeconds = Math.max(0, campfire.fuelSeconds - CAMPFIRE_COOK_SECONDS);
      if (campfire.fuelSeconds <= 0) {
        if (campfire.pendingCharcoalFromFuel) {
          campfire.inventory.charcoal = (campfire.inventory.charcoal ?? 0) + 1;
          campfire.pendingCharcoalFromFuel = false;
        }
        const refill = consumeNextFuelItem(campfire.inventory);
        if (refill) {
          const leftover = Math.max(0, CAMPFIRE_COOK_SECONDS - fuelBefore);
          campfire.fuelSeconds = Math.max(0, refill.seconds - leftover);
          campfire.maxFuelSeconds = Math.max(campfire.maxFuelSeconds, refill.seconds);
          campfire.pendingCharcoalFromFuel = refill.yieldsCharcoal;
        } else {
          campfire.lit = false;
          campfire.processProgress = 0;
        }
      }
      this.invalidateStructures();
    }

    this.deductCosts(effectiveCosts);
    switch (recipeId) {
      case "stone-pick":
        this.hasPick = true;
        this.toolDurability["stone-pick"] = 100;
        this.selectedSlot = 0;
        break;
      case "metal-pick":
        this.hasMetalPick = true;
        this.hasPick = true;
        this.toolDurability["metal-pick"] = 100;
        this.selectedSlot = 0;
        break;
      case "stone-hatchet":
        this.hasHatchet = true;
        this.toolDurability["stone-hatchet"] = 100;
        this.selectedSlot = 1;
        break;
      case "metal-hatchet":
        this.hasMetalHatchet = true;
        this.hasHatchet = true;
        this.toolDurability["metal-hatchet"] = 100;
        this.selectedSlot = 1;
        break;
      case "torch":
        this.hasTorch = true;
        this.toolDurability.torch = 100;
        this.selectedSlot = 4;
        break;
      case "waterskin":
        this.hasWaterskin = true;
        this.waterskinCharges = MAX_WATERSKIN_CHARGES;
        break;
      case "wooden-spear":
        this.spearCount += 3;
        this.selectedSlot = 2;
        break;
      case "pike":
        this.hasPike = true;
        this.toolDurability.pike = 100;
        this.selectedSlot = 2;
        break;
      case "wooden-club":
        this.hasClub = true;
        this.toolDurability["wooden-club"] = 100;
        this.selectedSlot = 3;
        break;
      case "bola":
        this.bolaCount += 2;
        this.selectedSlot = 6;
        break;
      case "slingshot":
        this.hasSlingshot = true;
        this.toolDurability.slingshot = 100;
        this.selectedSlot = 3;
        break;
      case "tranq-bow":
        this.hasTranqBow = true;
        this.toolDurability["tranq-bow"] = 100;
        this.tranqArrowCount += 6;
        this.selectedSlot = 3;
        break;
      case "crossbow":
        this.hasCrossbow = true;
        this.toolDurability.crossbow = 100;
        this.tranqArrowCount += 6;
        this.selectedSlot = 3;
        break;
      case "tranq-arrows":
        this.tranqArrowCount += 5;
        break;
      case "sedative":
        this.resources.sedative += 2;
        break;
      case "flintpowder":
        this.resources.flintpowder += 2;
        break;
      case "gunpowder":
        this.resources.gunpowder += 2;
        break;
      case "smelt-ingot":
        this.resources.metalIngot += 1;
        break;
      case "cook-meat":
        this.resources.cookedMeat += 1;
        break;
      case "hide-armor":
        this.hasHideArmor = true;
        break;
      case "flak-armor":
        this.hasFlakArmor = true;
        break;
      case "parasaur-saddle":
        this.hasParasaurSaddle = true;
        this.applySaddlesToTamedDinos();
        break;
      case "apex-saddle":
        this.hasApexSaddle = true;
        this.applySaddlesToTamedDinos();
        break;
    }

    this.invalidateResources();
    this.awardXp(recipe.category === "consumable" ? 12 : 26);
    this.emit({ type: "craft-item", recipe: recipeId });
    this.showToast(`Crafted ${recipe.label}!`, "gain");
    if (recipe.category === "tool" || recipe.category === "gear") {
      this.saveToStorage();
    }
    this.refreshEnvironmentAndPrompts();
    return true;
  }

  private findNearestUnsaddledRideableTame(): MutableDino | null {
    let best: MutableDino | null = null;
    let bestDist = Infinity;
    for (const dino of this.dinos) {
      if (
        !dino.tamed ||
        dino.aiState === "dead" ||
        !DINO_SPECIES_SPECS[dino.species].rideable ||
        (dino.saddled && dino.saddleArmor >= 25)
      ) {
        continue;
      }
      const dist = Math.hypot(dino.x - this.playerX, dino.z - this.playerZ);
      if (dist < bestDist) {
        bestDist = dist;
        best = dino;
      }
    }
    return best;
  }

  private hasSaddleFor(species: DinoSpeciesId): boolean {
    const spec = DINO_SPECIES_SPECS[species];
    if (spec.saddleType === "parasaur") {
      return this.hasParasaurSaddle;
    }
    if (spec.saddleType === "apex") {
      return this.hasApexSaddle;
    }
    return false;
  }

  private applySaddlesToTamedDinos(): void {
    for (const dino of this.dinos) {
      if (dino.tamed && this.hasSaddleFor(dino.species)) {
        dino.saddled = true;
        dino.saddleArmor = Math.max(dino.saddleArmor, 25);
        dino.metaVersion += 1;
      }
    }
  }

  rotatePlacement(delta: number): void {
    if (!Number.isFinite(delta) || delta === 0) {
      return;
    }
    this.placementYawOffset = wrapAngle(this.placementYawOffset + Math.sign(delta) * (Math.PI / 4));
    if (this.placementKind !== null) {
      this.updatePlacementPreview();
    }
  }

  demolishNearestStructure(preferredId?: string | null): boolean {
    let bestIdx = -1;
    if (preferredId) {
      const idx = this.structures.findIndex(
        (st) =>
          st.id === preferredId && Math.hypot(st.x - this.playerX, st.z - this.playerZ) <= 5.5,
      );
      if (idx >= 0) {
        bestIdx = idx;
      }
    }
    if (bestIdx < 0) {
      let bestDist = 5.5;
      for (let i = 0; i < this.structures.length; i += 1) {
        const st = this.structures[i];
        if (!st) {
          continue;
        }
        const d = Math.hypot(st.x - this.playerX, st.z - this.playerZ);
        if (d <= bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
    }
    if (bestIdx < 0) {
      return false;
    }
    const [removed] = this.structures.splice(bestIdx, 1);
    if (!removed) {
      return false;
    }
    if (this.activeContainerId === removed.id) {
      this.closeContainer();
    }
    // Return any items stored inside the demolished container so nothing is destroyed
    let returnedStored = false;
    for (const key of ALL_RESOURCE_IDS) {
      const storedQty = removed.inventory[key] ?? 0;
      if (storedQty > 0) {
        this.resources[key] += storedQty;
        returnedStored = true;
      }
    }
    if (returnedStored) {
      this.invalidateResources();
    }

    this.invalidateStructures();
    const costs = computeModularBuildCosts(removed.kind, removed.tier);
    this.refundCosts(costs, 0.5);
    this.showToast(
      `Demolished ${getStructureLabel(removed.kind)} (50% materials refunded).`,
      "info",
      2.6,
    );
    this.saveToStorage();
    this.refreshEnvironmentAndPrompts();
    return true;
  }

  cancelPlacement(): void {
    if (!this.placementKind) {
      return;
    }
    const costs =
      this.placementChargedCosts ??
      computeModularBuildCosts(this.placementKind, this.placementPaidTier);
    this.refundCosts(costs);
    this.placementKind = null;
    this.placementPos = null;
    this.placementValid = false;
    this.placementSnapped = false;
    this.placementPaidTier = this.placementTier;
    this.placementYawOffset = 0;
    this.placementChargedCosts = null;
    this.showToast("Placement cancelled (materials refunded).", "info", 2.2);
    this.refreshEnvironmentAndPrompts();
  }

  private updatePlacementPreview(): void {
    if (!this.placementKind) {
      this.placementPos = null;
      this.placementValid = false;
      this.placementSnapped = false;
      return;
    }
    const kind = this.placementKind;
    const isModular = isModularStructureKind(kind);
    const dist =
      kind === "campfire" ||
      kind === "storage-box" ||
      kind === "mortar-pestle" ||
      kind === "refining-forge" ||
      kind === "smithy"
        ? 4.2
        : isModular
          ? 4.6
          : 6.4;
    const rawX = this.playerX + Math.sin(this.playerYaw) * dist;
    const rawZ = this.playerZ + Math.cos(this.playerYaw) * dist;
    const clamped = computeIslandBoundaryPush(rawX, rawZ);

    if (isModular) {
      const snap = computeModularSnapPose(
        kind,
        clamped.x,
        clamped.z,
        wrapAngle(this.playerYaw + Math.PI + this.placementYawOffset),
        this.structures,
        sampleTerrainHeight,
      );
      const slope = sampleTerrainSlope(snap.x, snap.z);
      const obeliskClear = Math.hypot(snap.x - OBELISK_POS.x, snap.z - OBELISK_POS.z) >= 9.5;
      const valid =
        snap.valid && !clamped.hitBoundary && obeliskClear && (snap.snapped || slope <= 0.6);
      this.placementPos = { x: snap.x, y: snap.y, z: snap.z };
      this.placementValid = valid;
      this.placementSnapped = snap.snapped;
      return;
    }

    const y = sampleTerrainHeight(clamped.x, clamped.z);
    const slope = sampleTerrainSlope(clamped.x, clamped.z);

    let valid = !clamped.hitBoundary && y >= 0.15 && slope <= 0.55;
    if (valid && Math.hypot(clamped.x - OBELISK_POS.x, clamped.z - OBELISK_POS.z) < 9.5) {
      valid = false;
    }
    if (valid) {
      for (const st of this.structures) {
        if (isModularStructureKind(st.kind)) {
          continue;
        }
        if (Math.hypot(st.x - clamped.x, st.z - clamped.z) < 3.2) {
          valid = false;
          break;
        }
      }
    }

    this.placementPos = { x: clamped.x, y, z: clamped.z };
    this.placementValid = valid;
    this.placementSnapped = false;
  }

  private createStructureRecord(
    kind: StructureKind,
    x: number,
    y: number,
    z: number,
    yaw: number,
    tier?: StructureTier,
  ): MutableStructure {
    const resolvedTier: StructureTier =
      tier ??
      (isModularStructureKind(kind)
        ? this.placementTier
        : kind === "wood-shelter"
          ? "wood"
          : kind === "mortar-pestle" || kind === "refining-forge" || kind === "smithy"
            ? "stone"
            : "thatch");
    const isCampfire = kind === "campfire";
    const isForge = kind === "refining-forge";
    return {
      id: `struct-${kind}-${String(this.nextEntityId++)}`,
      kind,
      tier: resolvedTier,
      x,
      y,
      z,
      yaw: wrapAngle(yaw),
      lit: isCampfire,
      doorOpen: false,
      fuelSeconds: isCampfire ? CAMPFIRE_STARTER_FUEL_SECONDS : 0,
      maxFuelSeconds: isCampfire ? CAMPFIRE_MAX_FUEL_SECONDS : isForge ? FORGE_MAX_FUEL_SECONDS : 0,
      pendingCharcoalFromFuel: false,
      processProgress: 0,
      inventory: {},
      spoilage: createSpoilageState(),
    };
  }

  private confirmPlacement(): boolean {
    if (!this.placementKind || !this.placementPos) {
      return false;
    }
    this.updatePlacementPreview();
    if (!this.placementValid) {
      this.showToast("Need flatter dry ground or valid snap point.", "warn", 2.2);
      return false;
    }
    const kind = this.placementKind;
    let builtTier: StructureTier | undefined;
    if (isModularStructureKind(kind)) {
      if (this.placementPaidTier !== this.placementTier) {
        const currentCharged =
          this.placementChargedCosts ?? computeModularBuildCosts(kind, this.placementPaidTier);
        const targetCosts = computeModularBuildCosts(kind, this.placementTier);
        if (!this.canAffordCostsWithRefund(targetCosts, currentCharged)) {
          this.showToast(
            `Missing materials for ${this.placementTier.toUpperCase()} ${getStructureLabel(kind)}.`,
            "warn",
            2.2,
          );
          return false;
        }
        this.refundCosts(currentCharged);
        this.deductCosts(targetCosts);
        this.placementChargedCosts = targetCosts;
        this.placementPaidTier = this.placementTier;
      }
      builtTier = this.placementPaidTier;
    }
    let finalYaw = wrapAngle(this.playerYaw + Math.PI + this.placementYawOffset);
    if (isModularStructureKind(kind)) {
      const snap = computeModularSnapPose(
        kind,
        this.placementPos.x,
        this.placementPos.z,
        finalYaw,
        this.structures,
        sampleTerrainHeight,
      );
      finalYaw = snap.yaw;
    }
    const created = this.createStructureRecord(
      kind,
      this.placementPos.x,
      this.placementPos.y,
      this.placementPos.z,
      finalYaw,
      builtTier,
    );
    this.structures.push(created);
    this.invalidateStructures();
    this.stats.structuresBuilt += 1;

    const nextModularCosts = isModularStructureKind(kind)
      ? computeModularBuildCosts(kind, created.tier)
      : null;
    const keepPlacingModular = nextModularCosts !== null && this.canAffordCosts(nextModularCosts);
    if (nextModularCosts !== null && keepPlacingModular) {
      this.deductCosts(nextModularCosts);
      this.placementKind = kind;
      this.placementTier = created.tier;
      this.placementPaidTier = created.tier;
      this.placementChargedCosts = nextModularCosts;
      this.updatePlacementPreview();
    } else {
      this.placementKind = null;
      this.placementPos = null;
      this.placementValid = false;
      this.placementSnapped = false;
      this.placementPaidTier = this.placementTier;
      this.placementYawOffset = 0;
      this.placementChargedCosts = null;
    }

    const xpMap: Readonly<Record<StructureKind, number>> = {
      campfire: 30,
      "storage-box": 32,
      "thatch-hut": 45,
      "wood-shelter": 60,
      "mortar-pestle": 34,
      "refining-forge": 48,
      smithy: 56,
      foundation: 22,
      wall: 18,
      doorframe: 20,
      roof: 22,
    };
    const toastMap: Readonly<Record<StructureKind, string>> = {
      campfire: "Campfire lit!",
      "storage-box": "Storage Box placed! (+80 carry weight capacity)",
      "thatch-hut": "Thatch Hut built! Respawn bed registered.",
      "wood-shelter": "Wood Shelter built! Superior warmth (+11°C) & respawn bed registered.",
      "mortar-pestle": "Mortar & Pestle placed! Craft Sedative, Flintpowder & Gunpowder.",
      "refining-forge": "Refining Forge placed! Load fuel & Metal Ore to smelt Ingots.",
      smithy: "Smithy placed! Craft Metal tools, Pike, Crossbow & Flak Armor.",
      foundation: `${created.tier.toUpperCase()} Foundation snapped!`,
      wall: `${created.tier.toUpperCase()} Wall snapped!`,
      doorframe: `${created.tier.toUpperCase()} Doorframe placed! Press Interact to open/close.`,
      roof: `${created.tier.toUpperCase()} Roof snapped!`,
    };
    this.awardXp(xpMap[kind]);
    this.emit({ type: "place-structure", kind });
    this.showToast(
      keepPlacingModular
        ? `${created.tier.toUpperCase()} ${getStructureLabel(kind)} placed! Attack to place another, B/Esc to stop.`
        : toastMap[kind],
      "gain",
    );
    this.saveToStorage();
    this.refreshEnvironmentAndPrompts();
    return true;
  }

  // ============================================================================
  // Hotbar, Camera, Stances, Weather, Boss & Respawn
  // ============================================================================

  selectHotbarSlot(index: number): void {
    const idx = Number.isFinite(index) ? Math.trunc(index) : 0;
    const normalized = ((idx % HOTBAR_SLOT_COUNT) + HOTBAR_SLOT_COUNT) % HOTBAR_SLOT_COUNT;
    if (this.selectedSlot !== normalized) {
      this.selectedSlot = normalized;
      this.invalidateHotbar();
      if (normalized === 4 && this.hasTorch && !this.underwater) {
        if (this.toolDurability.torch > 0) {
          this.emit({ type: "torch-ignite" });
        } else {
          this.showToast("Torch burned out — repair in Codex!", "warn", 2.4);
        }
      }
    }
  }

  toggleCameraView(): CameraViewMode {
    this.cameraView = this.cameraView === "first-person" ? "third-person" : "first-person";
    return this.cameraView;
  }

  setWeather(weather: WeatherKind): void {
    this.weather = weather;
    this.weatherLocked = true;
    this.stepVitalsAndTemperature(0.001);
  }

  setDinoStance(dinoId: string, stance: DinoStance): boolean {
    const dino = this.dinos.find((d) => d.id === dinoId && d.tamed && d.aiState !== "dead");
    if (!dino) {
      return false;
    }
    dino.stance = stance;
    this.showToast(`${dino.name} stance: ${stance.toUpperCase()}`, "info", 2.2);
    return true;
  }

  summonObeliskGuardian(): boolean {
    if (this.mode !== "playing") {
      return false;
    }
    if (this.bossGuardianId !== null) {
      const activeBoss = this.dinos.find(
        (d) => d.id === this.bossGuardianId && d.aiState !== "dead",
      );
      if (activeBoss) {
        return false;
      }
    }

    const spawnPos = computeIslandBoundaryPush(OBELISK_POS.x, OBELISK_POS.z - 12);
    const guardian = this.createDinoFromSpawn({
      id: `dino-boss-guardian-${String(this.nextEntityId++)}`,
      species: "trex",
      name: BOSS_NAME,
      level: BOSS_LEVEL,
      colorVariant: 1,
      x: spawnPos.x,
      z: spawnPos.z,
      yaw: Math.PI,
      isBoss: true,
      maxHpOverride: BOSS_MAX_HP,
    });
    guardian.aiState = "chase";
    guardian.aggroTimer = 90;
    guardian.roarPulse = 1;
    guardian.specialCooldown = BOSS_ROAR_INTERVAL_SECONDS;
    this.dinos.push(guardian);
    this.bossGuardianId = guardian.id;
    this.bossDefeated = false;

    this.emit({ type: "boss-summon", name: guardian.name });
    this.emit({ type: "dino-roar", species: "trex", intense: true });
    this.showToast(
      `${guardian.name} summoned! Defeat the Guardian to unlock Obelisk Ascension!`,
      "warn",
      4.5,
    );
    this.refreshEnvironmentAndPrompts();
    return true;
  }

  private resolveKnockoutSlot(): {
    readonly itemId: ToolTierId;
    readonly label: string;
    readonly unlocked: boolean;
    readonly count: number | null;
  } {
    if (this.hasCrossbow && this.tranqArrowCount > 0) {
      return {
        itemId: "crossbow",
        label: "Crossbow",
        unlocked: true,
        count: this.tranqArrowCount,
      };
    }
    if (this.hasTranqBow && this.tranqArrowCount > 0) {
      return {
        itemId: "tranq-bow",
        label: "Tranq Bow",
        unlocked: true,
        count: this.tranqArrowCount,
      };
    }
    if (this.hasSlingshot && this.resources.stone > 0) {
      return {
        itemId: "slingshot",
        label: "Slingshot",
        unlocked: true,
        count: this.resources.stone,
      };
    }
    if (this.hasClub) {
      return {
        itemId: "wooden-club",
        label: "Club",
        unlocked: true,
        count: null,
      };
    }
    if (this.hasCrossbow) {
      return {
        itemId: "crossbow",
        label: "Crossbow",
        unlocked: true,
        count: 0,
      };
    }
    if (this.hasTranqBow) {
      return {
        itemId: "tranq-bow",
        label: "Tranq Bow",
        unlocked: true,
        count: 0,
      };
    }
    if (this.hasSlingshot) {
      return {
        itemId: "slingshot",
        label: "Slingshot",
        unlocked: true,
        count: 0,
      };
    }
    return {
      itemId: "wooden-club",
      label: "Club",
      unlocked: false,
      count: null,
    };
  }

  getActiveTool(): ToolTierId {
    switch (this.selectedSlot) {
      case 0:
        return this.hasMetalPick ? "metal-pick" : this.hasPick ? "stone-pick" : "fists";
      case 1:
        return this.hasMetalHatchet ? "metal-hatchet" : this.hasHatchet ? "stone-hatchet" : "fists";
      case 2:
        return this.hasPike ? "pike" : this.spearCount > 0 ? "wooden-spear" : "fists";
      case 3: {
        const ko = this.resolveKnockoutSlot();
        return ko.unlocked ? ko.itemId : "fists";
      }
      case 4:
        return this.hasTorch ? "torch" : "fists";
      case 5: {
        const hasFood = this.resources.cookedMeat + this.resources.sweetberry > 0;
        const canDrinkWaterskin =
          this.hasWaterskin && this.waterskinCharges > 0 && this.water < PLAYER_MAX_WATER - 1;
        return hasFood || canDrinkWaterskin ? "food" : "fists";
      }
      case 6:
        return this.bolaCount > 0 ? "bola" : "fists";
      default:
        return "fists";
    }
  }

  private getNormalizedDurability(tool: ToolTierId, unlocked: boolean): number | null {
    if (!unlocked || !DURABLE_TOOLS.includes(tool)) {
      return null;
    }
    return Math.round((this.toolDurability[tool] / 100) * 100) / 100;
  }

  private wearTool(tool: ToolTierId, amount: number): void {
    if (!DURABLE_TOOLS.includes(tool) || amount <= 0) {
      return;
    }
    const prev = this.toolDurability[tool];
    const next = Math.max(0, prev - amount);
    this.toolDurability[tool] = next;
    if (Math.round(prev) !== Math.round(next)) {
      this.invalidateHotbar();
    }
    if (prev > 0 && next <= 0) {
      this.showToast("Tool durability depleted! Repair in Codex Menu.", "warn", 2.8);
    }
  }

  private buildHotbarSnapshot(): readonly HotbarSlotSnapshot[] {
    const foodCount = this.resources.cookedMeat + this.resources.sweetberry;
    const ko = this.resolveKnockoutSlot();
    const pickItem: ToolTierId = this.hasMetalPick
      ? "metal-pick"
      : this.hasPick
        ? "stone-pick"
        : "fists";
    const hatchetItem: ToolTierId = this.hasMetalHatchet ? "metal-hatchet" : "stone-hatchet";
    const spearItem: ToolTierId = this.hasPike ? "pike" : "wooden-spear";

    return [
      {
        index: 0,
        role: "pick",
        itemId: pickItem,
        label: this.hasMetalPick ? "Metal Pick" : this.hasPick ? "Stone Pick" : "Fists",
        unlocked: true,
        count: null,
        durability: this.getNormalizedDurability(pickItem, this.hasPick || this.hasMetalPick),
      },
      {
        index: 1,
        role: "hatchet",
        itemId: hatchetItem,
        label: this.hasMetalHatchet ? "Metal Hatchet" : "Hatchet",
        unlocked: this.hasHatchet || this.hasMetalHatchet,
        count: null,
        durability: this.getNormalizedDurability(
          hatchetItem,
          this.hasHatchet || this.hasMetalHatchet,
        ),
      },
      {
        index: 2,
        role: "spear",
        itemId: spearItem,
        label: this.hasPike ? "Metal Pike" : "Spear",
        unlocked: this.hasPike || this.spearCount > 0,
        count: this.hasPike ? null : this.spearCount,
        durability: this.hasPike ? this.getNormalizedDurability("pike", true) : null,
      },
      {
        index: 3,
        role: "knockout",
        itemId: ko.itemId,
        label: ko.label,
        unlocked: ko.unlocked,
        count: ko.count,
        durability: this.getNormalizedDurability(ko.itemId, ko.unlocked),
      },
      {
        index: 4,
        role: "torch",
        itemId: "torch",
        label: this.hasTorch && this.toolDurability.torch <= 0 ? "Torch (Out)" : "Torch",
        unlocked: this.hasTorch && this.toolDurability.torch > 0,
        count: null,
        durability: this.getNormalizedDurability("torch", this.hasTorch),
      },
      {
        index: 5,
        role: "food",
        itemId: "food",
        label: this.resources.cookedMeat > 0 ? "Cooked Meat" : "Berries",
        unlocked: foodCount > 0 || (this.hasWaterskin && this.waterskinCharges > 0),
        count: foodCount,
        durability: null,
      },
      {
        index: 6,
        role: "bola",
        itemId: "bola",
        label: "Bola",
        unlocked: this.bolaCount > 0,
        count: this.bolaCount,
        durability: null,
      },
    ];
  }

  whistleAll(order?: WhistleOrder): void {
    const nextOrder: WhistleOrder = order ?? (this.whistleMode === "follow" ? "stay" : "follow");
    if (nextOrder === "attack-target" || nextOrder === "move-to") {
      this.executeWhistleOption(nextOrder);
      return;
    }
    this.whistleMode = nextOrder;
    this.whistleMoveTarget = null;
    this.whistleTargetDinoId = null;
    let affected = 0;
    for (const dino of this.dinos) {
      if (dino.tamed && dino.aiState !== "dead" && dino.id !== this.mountedDinoId) {
        dino.whistleOrder = nextOrder;
        dino.preAttackOrder = nextOrder === "stay" ? "stay" : "follow";
        dino.aiState = nextOrder;
        affected += 1;
      }
    }
    this.emit({ type: "whistle", order: nextOrder });
    this.showToast(
      affected > 0
        ? `Whistled ${String(affected)} tamed dino${affected > 1 ? "s" : ""}: ${nextOrder === "follow" ? "FOLLOW" : "STAY"}`
        : `Whistle stance set: ${nextOrder === "follow" ? "FOLLOW" : "STAY"}`,
      "info",
      2.4,
    );
  }

  commandDino(dinoId: string, order: WhistleOrder): boolean {
    const dino = this.dinos.find((d) => d.id === dinoId && d.tamed && d.aiState !== "dead");
    if (!dino) {
      return false;
    }
    dino.whistleOrder = order;
    if (order === "follow" || order === "stay") {
      dino.preAttackOrder = order;
    }
    if (dino.id !== this.mountedDinoId) {
      dino.aiState = order === "stay" ? "stay" : "follow";
    }
    this.emit({ type: "whistle", order });
    this.showToast(
      `${dino.name}: ${order === "follow" ? "Following you" : order === "stay" ? "Holding position" : order === "attack-target" ? "Attacking target" : "Moving to point"}`,
      "info",
      2.2,
    );
    return true;
  }

  respawnPlayer(): void {
    if (this.mode !== "dead") {
      return;
    }
    if (this.placementKind !== null) {
      this.cancelPlacement();
    }
    const bed = this.findRespawnBed();
    const safePoint = this.computeSafeRespawnPoint();
    this.playerX = safePoint.x;
    this.playerZ = safePoint.z;
    this.playerY = safePoint.y;
    this.playerVy = 0;
    this.playerKnockVx = 0;
    this.playerKnockVz = 0;
    this.playerYaw = 0;
    this.playerPitch = 0;
    this.onGround = true;
    this.wasAirborne = false;
    this.airbornePeakY = safePoint.y;
    this.inWater = isWaterAt(this.playerX, this.playerZ);
    this.underwater = false;
    this.crouching = false;
    this.footstepAccum = 0;
    this.hp = this.getPlayerMaxHp();
    this.stamina = this.getPlayerMaxStamina();
    this.oxygen = this.getPlayerMaxOxygen();
    this.torpor = 0;
    this.isUnconscious = false;
    this.food = PLAYER_MAX_FOOD;
    this.water = PLAYER_MAX_WATER;
    this.venomTimer = 0;
    this.playerBleedTimer = 0;
    this.hurtFlash = 0;
    this.mountedDinoId = null;
    if (this.projectiles.length > 0) {
      this.projectiles.length = 0;
      this.invalidateProjectiles();
    }
    this.mode = "playing";
    this.activeOverlay = "none";
    this.activeContainerId = null;

    for (const dino of this.dinos) {
      if (dino.tamed || dino.aiState === "dead" || dino.aiState === "unconscious") {
        continue;
      }
      if (dino.aiState === "chase" || dino.aiState === "attack") {
        dino.aiState = "wander";
        dino.aggroTimer = 0;
        dino.speed = 0;
      }
      if (
        DINO_SPECIES_SPECS[dino.species].temperament === "aggressive" &&
        !DINO_SPECIES_SPECS[dino.species].aquatic
      ) {
        const dist = Math.hypot(dino.x - this.playerX, dino.z - this.playerZ);
        if (dist < 16) {
          const awayX = dino.homeX - this.playerX;
          const awayZ = dino.homeZ - this.playerZ;
          const len = Math.hypot(awayX, awayZ);
          const nx = len > 0.1 ? dino.homeX : this.playerX + 20;
          const nz = len > 0.1 ? dino.homeZ : this.playerZ + 20;
          const pushed = computeIslandBoundaryPush(nx, nz);
          dino.x = pushed.x;
          dino.z = pushed.z;
          dino.y = Math.max(
            sampleTerrainHeight(dino.x, dino.z),
            WATER_Y - DINO_SPECIES_SPECS[dino.species].height * 0.4,
          );
        }
      }
    }

    this.showToast(
      bed
        ? `Respawned at your ${getStructureLabel(bed.kind)}! Follow the green Death Beacon.`
        : "Respawned at South Beach!",
      "info",
      3.5,
    );
    this.refreshEnvironmentAndPrompts();
  }

  continueSandbox(): void {
    if (this.mode !== "ascended") {
      return;
    }
    this.sandboxContinued = true;
    this.mode = "playing";
    this.activeOverlay = "none";
    this.showToast(
      "Sandbox mode active — continue exploring and taming Primeval Isle!",
      "tame",
      3.8,
    );
    this.saveToStorage();
  }

  // ============================================================================
  // Main Simulation Step
  // ============================================================================

  step(dt: number, input: SimInputFrame): void {
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    if (safeDt <= 0) {
      return;
    }

    if (this.toast) {
      this.toast.remaining -= safeDt;
      if (this.toast.remaining <= 0) {
        this.toast = null;
      }
    }

    if (this.activeJournalBanner) {
      this.activeJournalBanner.remaining -= safeDt;
      if (this.activeJournalBanner.remaining <= 0) {
        this.activeJournalBanner = null;
      }
    }

    if (this.harvestFeed.length > 0) {
      for (let i = this.harvestFeed.length - 1; i >= 0; i -= 1) {
        const item = this.harvestFeed[i];
        if (!item) {
          continue;
        }
        item.remaining -= safeDt;
        if (item.remaining <= 0) {
          this.harvestFeed.splice(i, 1);
        }
      }
      this.invalidateHarvestFeed();
    }

    if (this.mode !== "playing") {
      return;
    }

    if (this.activeOverlay !== "none") {
      return;
    }

    // Advance 24h day-night clock & emit phase transition stinger events
    this.timeMinutes += safeDt * MINUTES_PER_REAL_SECOND;
    if (this.timeMinutes >= DAY_MINUTES) {
      this.timeMinutes -= DAY_MINUTES;
      this.day += 1;
      this.showToast(`Day ${String(this.day)} dawns over Primeval Isle.`, "info", 3.0);
    }
    const currentPhase = getDayPhase(this.timeMinutes);
    if (currentPhase !== this.lastDayPhase) {
      this.lastDayPhase = currentPhase;
      this.emit({ type: "day-phase-change", phase: currentPhase });
    }

    // Dynamic weather cycle
    if (!this.weatherLocked) {
      this.weatherTimer -= safeDt;
      if (this.weatherTimer <= 0) {
        const roll = this.nextRandom();
        const nextWeather: WeatherKind = roll < 0.55 ? "clear" : roll < 0.8 ? "rain" : "fog";
        if (nextWeather !== this.weather) {
          this.weather = nextWeather;
        }
        this.weatherTimer = 110 + this.nextRandom() * 30;
      }
    }

    // Decay transient visual & boost timers
    this.awakeningProgress = Math.max(0, this.awakeningProgress - safeDt * 0.5);
    this.hurtFlash = Math.max(0, this.hurtFlash - safeDt * 2.2);
    this.attackCooldown = Math.max(0, this.attackCooldown - safeDt);
    this.shiverCooldown = Math.max(0, this.shiverCooldown - safeDt);
    if (this.xpBoostTimer > 0) {
      this.xpBoostTimer = Math.max(0, this.xpBoostTimer - safeDt);
    }
    if (this.swingProgress > 0) {
      this.swingProgress = Math.max(0, this.swingProgress - safeDt / ATTACK_SWING_DURATION);
    }

    // Death Cache countdown timer (600s)
    if (this.deathBeacon.active) {
      this.deathBeacon.remainingSeconds = Math.max(0, this.deathBeacon.remainingSeconds - safeDt);
      if (this.deathBeacon.remainingSeconds <= 0) {
        this.deathBeacon.active = false;
        this.deathBeacon.dropped = createEmptyResources();
        this.showToast("Your Death Cache bag decomposed!", "warn", 3.0);
      }
    }

    // Artifact Cave pedestal respawn timer
    if (!this.artifactCaveReady) {
      this.artifactCaveRespawn = Math.max(0, this.artifactCaveRespawn - safeDt);
      if (this.artifactCaveRespawn <= 0) {
        this.artifactCaveReady = true;
      }
    }

    // Step food spoilage (player & containers/tames) and station fuel/cooking/smelting
    this.stepSpoilageAndStations(safeDt);

    // Torch fuel wear while actively held above water
    if (
      this.selectedSlot === 4 &&
      this.hasTorch &&
      this.toolDurability.torch > 0 &&
      !this.underwater
    ) {
      this.wearTool("torch", 0.5 * safeDt);
    }

    // Hotbar, camera view, crouch, placement rotation/tier & whistle commands (blocked while unconscious)
    if (!this.isUnconscious) {
      if (Number.isFinite(input.hotbarDelta) && input.hotbarDelta !== 0) {
        this.selectHotbarSlot(this.selectedSlot + Math.sign(input.hotbarDelta));
      }
      if (input.toggleCameraPressed) {
        this.toggleCameraView();
      }
      if (input.crouchPressed && this.mountedDinoId === null && !this.underwater) {
        this.crouching = !this.crouching;
      }
      if (input.cyclePlacementTierPressed) {
        this.cyclePlacementTier();
      }
      if (
        this.placementKind !== null &&
        input.rotatePlacementDelta !== undefined &&
        Number.isFinite(input.rotatePlacementDelta) &&
        input.rotatePlacementDelta !== 0
      ) {
        this.rotatePlacement(input.rotatePlacementDelta);
      }
      if (input.whistlePressed) {
        this.whistleAll();
      }
      if (
        input.openContainerPressed &&
        this.placementKind === null &&
        this.mountedDinoId === null
      ) {
        this.tryOpenNearestContainer();
      }

      // Look rotation
      const safeYawDelta = Number.isFinite(input.lookYawDelta) ? input.lookYawDelta : 0;
      const safePitchDelta = Number.isFinite(input.lookPitchDelta) ? input.lookPitchDelta : 0;
      this.playerYaw = wrapAngle(this.playerYaw + safeYawDelta);
      this.playerPitch = clamp(this.playerPitch + safePitchDelta, MIN_PITCH_RAD, MAX_PITCH_RAD, 0);
    }

    // Movement (mounted, unconscious, or on-foot)
    if (this.isUnconscious) {
      this.sprinting = false;
    } else if (this.mountedDinoId !== null) {
      this.stepMountedMovement(safeDt, input);
    } else {
      this.stepFootMovement(safeDt, input);
    }

    // Placement preview update
    if (this.placementKind !== null) {
      this.updatePlacementPreview();
    }

    // Update environment (shelter, campfire, weather, temperature, oxygen, torpor, vitals)
    const stillPlaying = this.stepVitalsAndTemperature(safeDt);

    // Handle player actions
    if (stillPlaying && !this.isUnconscious) {
      this.handlePlayerActions(input);
    }

    // Step world actors
    this.stepNodes(safeDt);
    this.stepBeacons(safeDt);
    if (stillPlaying && this.isPlayingMode()) {
      this.stepProjectiles(safeDt);
      this.stepDinos(safeDt);
    }

    // Recompute focus scan bracket & context prompt
    this.refreshEnvironmentAndPrompts();
  }

  private stepSpoilageAndStations(dt: number): void {
    const playerSpoil = stepFoodSpoilage(this.resources, this.playerSpoilage, dt, false);
    if (
      playerSpoil.meatSpoiled > 0 ||
      playerSpoil.cookedMeatSpoiled > 0 ||
      playerSpoil.berriesSpoiled > 0
    ) {
      this.invalidateResources();
    }

    let structuresDirty = false;
    for (const st of this.structures) {
      if (isContainerStructureKind(st.kind)) {
        const spoil = stepFoodSpoilage(st.inventory, st.spoilage, dt, true);
        if (spoil.meatSpoiled > 0 || spoil.cookedMeatSpoiled > 0 || spoil.berriesSpoiled > 0) {
          structuresDirty = true;
        }
      }
      if (isBurnableStationKind(st.kind)) {
        const res = stepStationProcessing(st, dt);
        if (res.stateChanged || res.inventoryChanged) {
          structuresDirty = true;
        }
      }
    }
    if (structuresDirty) {
      this.invalidateStructures();
    }

    for (const dino of this.dinos) {
      if (dino.tamed && dino.aiState !== "dead") {
        const spoil = stepFoodSpoilage(dino.inventory, dino.spoilage, dt, true);
        if (spoil.meatSpoiled > 0 || spoil.cookedMeatSpoiled > 0 || spoil.berriesSpoiled > 0) {
          dino.metaVersion += 1;
        }
      }
    }
  }

  private tryOpenNearestContainer(): boolean {
    let bestStruct: MutableStructure | null = null;
    let bestDist = 5.2;
    for (const st of this.structures) {
      if (!isContainerStructureKind(st.kind)) {
        continue;
      }
      const d = Math.hypot(st.x - this.playerX, st.z - this.playerZ);
      if (d <= bestDist) {
        bestDist = d;
        bestStruct = st;
      }
    }
    if (bestStruct) {
      return this.openContainer(bestStruct.id);
    }
    let bestDino: MutableDino | null = null;
    let bestDinoDist = 6.4;
    for (const dino of this.dinos) {
      if (!dino.tamed || dino.aiState === "dead") {
        continue;
      }
      const d = Math.hypot(dino.x - this.playerX, dino.z - this.playerZ);
      if (d <= bestDinoDist) {
        bestDinoDist = d;
        bestDino = dino;
      }
    }
    if (bestDino) {
      return this.openContainer(bestDino.id);
    }
    return false;
  }

  private isPlayingMode(): boolean {
    return this.mode === "playing";
  }

  private resolveObstacleCollisionsInPlace(
    pos: { x: number; z: number },
    entityRadius: number,
  ): void {
    // 1. Solid Alien Obelisk hexagonal Tribute Pedestal
    pushOutFromObstacle(pos, OBELISK_POS.x, OBELISK_POS.z, OBELISK_COLLIDER_RADIUS, entityRadius);

    // 1b. Solid Artifact Cave basalt perimeter walls & back wall (mouth stays open on SE side)
    if (
      Math.hypot(pos.x - ARTIFACT_CAVE_GEOM.centerX, pos.z - ARTIFACT_CAVE_GEOM.centerZ) <=
      16 + entityRadius
    ) {
      for (const wall of ARTIFACT_CAVE_GEOM.colliders) {
        pushOutFromObstacle(pos, wall.x, wall.z, wall.radius, entityRadius);
      }
    }

    // 2. Non-depleted boulders, metal nodes & tree trunks
    for (const node of this.nodes) {
      if (node.depleted) {
        continue;
      }
      const radius = getResourceColliderRadius(node.kind, node.x, node.z, node.scale);
      if (radius > 0) {
        pushOutFromObstacle(pos, node.x, node.z, radius, entityRadius);
      }
    }

    // 3. Solid placed structures (oriented walls/closed doors + radial huts/stations)
    for (const st of this.structures) {
      if (st.kind === "wall" || (st.kind === "doorframe" && !st.doorOpen)) {
        pushOutFromOrientedWall(pos, st.x, st.z, st.yaw, SNAP_GRID_SIZE * 0.5, 0.22, entityRadius);
      } else {
        const radius = getStructureColliderRadius(st.kind);
        if (radius > 0) {
          pushOutFromObstacle(pos, st.x, st.z, radius, entityRadius);
        }
      }
    }

    // 4. Soft island boundary radius clamp (zero-alloc)
    if (!Number.isFinite(pos.x) || !Number.isFinite(pos.z)) {
      pos.x = 0;
      pos.z = 0;
      return;
    }
    const dist = Math.hypot(pos.x, pos.z);
    if (dist > ISLAND_BOUNDARY_RADIUS && dist > 0) {
      const scale = ISLAND_BOUNDARY_RADIUS / dist;
      pos.x *= scale;
      pos.z *= scale;
    }
  }

  private resolveObstacleCollisions(
    rawX: number,
    rawZ: number,
    entityRadius: number,
  ): { readonly x: number; readonly z: number } {
    const pos = this.scratchCollisionPos;
    pos.x = rawX;
    pos.z = rawZ;
    this.resolveObstacleCollisionsInPlace(pos, entityRadius);
    return computeIslandBoundaryPush(pos.x, pos.z);
  }

  private detectGroundFootstepSurface(x: number, z: number, playerY: number): FootstepSurface {
    for (let i = 0; i < this.structures.length; i += 1) {
      const st = this.structures[i];
      if (!st) {
        continue;
      }
      if (Math.abs(playerY - st.y) > 0.45) {
        continue;
      }
      if (st.kind === "foundation" || st.kind === "roof") {
        const dx = x - st.x;
        const dz = z - st.z;
        const cos = Math.cos(st.yaw);
        const sin = Math.sin(st.yaw);
        const localX = dx * cos - dz * sin;
        const localZ = dx * sin + dz * cos;
        const half = SNAP_GRID_SIZE * 0.5 + 0.15;
        if (Math.abs(localX) <= half && Math.abs(localZ) <= half) {
          return st.tier === "stone" ? "rock" : "wood";
        }
      } else if (
        st.kind === "refining-forge" ||
        st.kind === "smithy" ||
        st.kind === "mortar-pestle"
      ) {
        if (Math.hypot(x - st.x, z - st.z) <= STATION_COLLIDER_RADIUS + 0.25) {
          return "rock";
        }
      } else if (st.kind === "storage-box") {
        if (Math.hypot(x - st.x, z - st.z) <= STORAGE_BOX_COLLIDER_RADIUS + 0.25) {
          return "wood";
        }
      } else if (st.kind === "thatch-hut") {
        if (Math.hypot(x - st.x, z - st.z) <= THATCH_HUT_COLLIDER_RADIUS + 0.35) {
          return "wood";
        }
      } else if (st.kind === "wood-shelter") {
        if (Math.hypot(x - st.x, z - st.z) <= WOOD_SHELTER_COLLIDER_RADIUS + 0.35) {
          return "wood";
        }
      }
    }

    if (isInsideArtifactCave(x, z)) {
      return "rock";
    }
    const biome = sampleBiome(x, z);
    if (
      biome === "highland-ridge" ||
      biome === "obelisk-plateau" ||
      sampleTerrainSlope(x, z) > 0.42
    ) {
      return "rock";
    }
    if (biome === "south-beach") {
      return "sand";
    }
    return "dirt";
  }

  private stepFootMovement(dt: number, input: SimInputFrame): void {
    const prevX = this.playerX;
    const prevZ = this.playerZ;
    const prevUnderwater = this.underwater;
    const rawMoveY = Number.isFinite(input.moveY) ? input.moveY : 0;
    const rawMoveX = Number.isFinite(input.moveX) ? input.moveX : 0;
    const forwardInput = clamp(-rawMoveY, -1, 1, 0);
    const strafeInput = clamp(rawMoveX, -1, 1, 0);
    const inputMag = Math.hypot(forwardInput, strafeInput);
    const normForward = inputMag > 1 ? forwardInput / inputMag : forwardInput;
    const normStrafe = inputMag > 1 ? strafeInput / inputMag : strafeInput;

    const overweight = this.isPlayerOverweight();
    const encumbered = this.isPlayerEncumbered();
    const injured = this.isPlayerInjured();
    const wantsSprint =
      input.sprint &&
      inputMag > 0.15 &&
      this.stamina > 4 &&
      !this.inWater &&
      !encumbered &&
      !overweight &&
      !this.crouching;
    this.sprinting = wantsSprint;

    const swimExhaustedMult = this.inWater && this.stamina <= 0 ? 0.62 : 1.0;
    let moveSpeed = overweight
      ? 0
      : this.inWater
        ? this.getSwimSpeed() * swimExhaustedMult
        : wantsSprint
          ? SPRINT_SPEED
          : this.crouching
            ? WALK_SPEED * 0.55
            : WALK_SPEED;
    if (encumbered && !overweight) {
      moveSpeed *= 0.55;
    }
    if (injured) {
      moveSpeed *= 0.72;
    }
    if (this.venomTimer > 0) {
      moveSpeed *= 0.55;
    }

    const sinY = Math.sin(this.playerYaw);
    const cosY = Math.cos(this.playerYaw);
    const dx = (sinY * normForward + cosY * normStrafe) * moveSpeed * dt + this.playerKnockVx * dt;
    const dz = (cosY * normForward - sinY * normStrafe) * moveSpeed * dt + this.playerKnockVz * dt;

    // Dampen combat knockback smoothly
    const knockDecay = Math.exp(-8 * dt);
    this.playerKnockVx *= knockDecay;
    this.playerKnockVz *= knockDecay;
    if (Math.hypot(this.playerKnockVx, this.playerKnockVz) < 0.05) {
      this.playerKnockVx = 0;
      this.playerKnockVz = 0;
    }

    const nextPos = this.resolveObstacleCollisions(
      this.playerX + dx,
      this.playerZ + dz,
      PLAYER_COLLIDER_RADIUS,
    );
    this.playerX = nextPos.x;
    this.playerZ = nextPos.z;

    const maxStamina = this.getPlayerMaxStamina();
    if (wantsSprint) {
      this.stamina = Math.max(0, this.stamina - 18 * dt);
    } else if (this.underwater && inputMag > 0.15) {
      this.stamina = Math.max(0, this.stamina - 4 * dt);
    } else if (this.attackCooldown <= 0) {
      const regen = inputMag > 0.1 ? 14 : 22;
      this.stamina = Math.min(maxStamina, this.stamina + regen * dt);
    }

    const groundY = sampleTerrainHeight(this.playerX, this.playerZ);
    const deepWater = groundY <= WATER_Y - 0.85;

    if (deepWater && this.playerY <= WATER_Y - 0.55) {
      // Full 3D Underwater Swimming & Diving (G8)
      this.crouching = false;
      const swimSpeed = overweight ? 0 : this.getSwimSpeed() * swimExhaustedMult;
      const swimStep = computeUnderwaterVerticalStep(
        this.playerY,
        groundY,
        this.playerPitch,
        normForward,
        swimSpeed,
        input.jumpHeld === true || input.jumpPressed,
        input.diveHeld === true,
        dt,
      );
      this.playerY = swimStep.y;
      this.playerVy = 0;
      this.onGround = false;
      this.wasAirborne = false;
      this.airbornePeakY = this.playerY;
      this.inWater = true;
      this.underwater = swimStep.underwater;
    } else {
      const floorY = Math.max(groundY, WATER_Y - 0.65);

      if (
        input.jumpPressed &&
        this.onGround &&
        !encumbered &&
        !overweight &&
        !injured &&
        this.stamina >= 10
      ) {
        this.crouching = false;
        this.playerVy = JUMP_IMPULSE;
        this.onGround = false;
        this.wasAirborne = true;
        this.airbornePeakY = this.playerY;
        this.stamina = Math.max(0, this.stamina - 12);
      }

      if (!this.onGround || this.playerY > floorY + 0.01) {
        if (!this.wasAirborne) {
          this.wasAirborne = true;
          this.airbornePeakY = this.playerY;
        } else if (this.playerY > this.airbornePeakY) {
          this.airbornePeakY = this.playerY;
        }
        this.playerVy -= GRAVITY * dt;
        this.playerY += this.playerVy * dt;
        if (this.playerY <= floorY) {
          this.playerY = floorY;
          this.playerVy = 0;
          this.onGround = true;
          const drop = this.airbornePeakY - this.playerY;
          this.wasAirborne = false;
          const landedInWater = groundY < WATER_Y - 0.05;
          if (!landedInWater && drop > FALL_DAMAGE_THRESHOLD_M) {
            const fallDmg = Math.round((drop - FALL_DAMAGE_THRESHOLD_M) * FALL_DAMAGE_PER_METER);
            if (fallDmg > 0) {
              this.emit({ type: "fall-damage", amount: fallDmg });
              this.applyPlayerDamage(fallDmg, false, true, false);
              if (this.isPlayingMode()) {
                this.showToast(`Hard landing! -${String(fallDmg)} HP`, "warn", 2.2);
              }
            }
          }
        }
      } else {
        this.playerY = floorY;
        this.playerVy = 0;
        this.onGround = true;
        this.wasAirborne = false;
        this.airbornePeakY = this.playerY;
      }

      this.inWater = groundY < WATER_Y - 0.05;
      this.underwater = false;
    }

    if (this.underwater !== prevUnderwater) {
      this.emit({ type: "water-submerge", submerged: this.underwater });
    }

    if (this.inWater && this.hasWaterskin && this.waterskinCharges < MAX_WATERSKIN_CHARGES) {
      this.waterskinCharges = MAX_WATERSKIN_CHARGES;
      this.invalidateHotbar();
    }

    // Footstep / swim stroke telemetry (strides synced with sceneController head-bob frequencies)
    if (this.onGround || this.inWater || this.underwater) {
      const gait: FootstepGait = this.underwater
        ? "swim"
        : this.sprinting
          ? "sprint"
          : this.crouching
            ? "crouch"
            : "walk";
      const stride =
        gait === "sprint" ? 2.4 : gait === "crouch" ? 1.65 : gait === "swim" ? 2.1 : 2.05;
      const moved = Math.hypot(this.playerX - prevX, this.playerZ - prevZ);
      if (moved < 0.005) {
        this.footstepAccum = Math.min(this.footstepAccum, stride * 0.65);
      } else {
        this.footstepAccum += moved;
        if (this.footstepAccum >= stride) {
          this.footstepAccum %= stride;
          const surface: FootstepSurface = this.underwater
            ? "swim"
            : this.inWater
              ? "water"
              : this.detectGroundFootstepSurface(this.playerX, this.playerZ, this.playerY);
          this.emit({ type: "footstep", surface, mounted: false, gait });
        }
      }
    }
  }

  private stepMountedMovement(dt: number, input: SimInputFrame): void {
    const mount = this.dinos.find((d) => d.id === this.mountedDinoId && d.aiState !== "dead");
    if (!mount) {
      this.mountedDinoId = null;
      this.stepFootMovement(dt, input);
      return;
    }

    const prevX = mount.x;
    const prevZ = mount.z;
    const prevUnderwater = this.underwater;
    const spec = DINO_SPECIES_SPECS[mount.species];
    const rawMoveY = Number.isFinite(input.moveY) ? input.moveY : 0;
    const rawMoveX = Number.isFinite(input.moveX) ? input.moveX : 0;
    const forwardInput = clamp(-rawMoveY, -1, 1, 0);
    const strafeInput = clamp(rawMoveX, -1, 1, 0);
    const inputMag = Math.hypot(forwardInput, strafeInput);

    if (inputMag > 0.1 || mount.chargeTimer > 0) {
      mount.yaw = lerpAngle(mount.yaw, this.playerYaw, 8 * dt);
    }

    const charging = mount.chargeTimer > 0;
    mount.chargeTimer = Math.max(0, mount.chargeTimer - dt);

    const wantsSprint =
      (input.sprint || charging) && (inputMag > 0.1 || charging) && mount.stamina > 5;
    this.sprinting = wantsSprint;

    const sinY = Math.sin(this.playerYaw);
    const cosY = Math.cos(this.playerYaw);
    const fwd = charging ? 1 : forwardInput;
    const str = charging ? 0 : strafeInput;
    const mag = Math.hypot(fwd, str);
    const nf = mag > 1 ? fwd / mag : fwd;
    const ns = mag > 1 ? str / mag : str;

    // 1. Flyable Pteranodon 3D Flight + Safe Auto-Glide at 0 Stamina (G5)
    if (spec.flying) {
      const groundY = sampleTerrainHeight(mount.x, mount.z);
      const floorY = Math.max(groundY, WATER_Y + 0.15);

      if (!mount.flying && input.jumpPressed && mount.stamina >= 10) {
        mount.flying = true;
        mount.vy = 6.8;
        mount.stamina = Math.max(0, mount.stamina - 10);
      }

      if (mount.flying) {
        const autoGliding = mount.stamina <= 0;
        const speedMult = charging ? 1.8 : 1.0;
        const flySpeed = autoGliding
          ? 5.5
          : (wantsSprint ? spec.runSpeed : spec.walkSpeed * 2.0) * speedMult;
        const moveDist = flySpeed * dt;
        const nextPos = computeIslandBoundaryPush(
          mount.x + (sinY * (autoGliding ? 1 : nf) + cosY * (autoGliding ? 0 : ns)) * moveDist,
          mount.z + (cosY * (autoGliding ? 1 : nf) - sinY * (autoGliding ? 0 : ns)) * moveDist,
        );
        mount.x = nextPos.x;
        mount.z = nextPos.z;
        mount.speed = autoGliding || mag > 0.05 || charging ? flySpeed : 2.5;

        const nextGroundY = sampleTerrainHeight(mount.x, mount.z);
        const nextFloorY = Math.max(nextGroundY, WATER_Y + 0.15);

        if (autoGliding) {
          // Safe auto-glide descent (never crashes or deals fall damage!)
          mount.vy = -2.4;
          mount.y = Math.max(nextFloorY, mount.y + mount.vy * dt);
          if (mount.y <= nextFloorY + 0.1) {
            mount.y = nextFloorY;
            mount.vy = 0;
            mount.flying = false;
            this.showToast("Pteranodon glided safely to the ground to rest.", "info", 2.2);
          }
        } else {
          let vertVel = Math.sin(this.playerPitch) * nf * flySpeed * 0.75;
          if (input.jumpHeld || input.jumpPressed) {
            vertVel += 7.2;
          }
          if (input.diveHeld) {
            vertVel -= 8.0;
          }
          if (mount.vy > 0 && vertVel <= 0) {
            mount.vy = Math.max(0, mount.vy - 12 * dt);
            vertVel += mount.vy;
          } else {
            mount.vy = vertVel;
          }
          mount.y = clamp(mount.y + vertVel * dt, nextFloorY, 46, nextFloorY);
          const drain = wantsSprint ? 18 : mag > 0.1 ? 9 : 5;
          mount.stamina = Math.max(0, mount.stamina - drain * dt);
          if (
            mount.y <= nextFloorY + 0.08 &&
            !input.jumpHeld &&
            !input.jumpPressed &&
            (input.diveHeld || this.playerPitch < -0.15)
          ) {
            mount.y = nextFloorY;
            mount.vy = 0;
            mount.flying = false;
          }
        }
      } else {
        const baseSpeed = wantsSprint ? spec.runSpeed * 0.55 : spec.walkSpeed;
        const moveDist = baseSpeed * dt;
        const nextPos = this.resolveObstacleCollisions(
          mount.x + (sinY * nf + cosY * ns) * moveDist,
          mount.z + (cosY * nf - sinY * ns) * moveDist,
          Math.min(1.4, spec.radius * 0.75),
        );
        mount.x = nextPos.x;
        mount.z = nextPos.z;
        mount.speed = mag > 0.05 ? baseSpeed : 0;
        mount.y = Math.max(sampleTerrainHeight(mount.x, mount.z), WATER_Y + 0.1);
        mount.vy = 0;
        mount.stamina = Math.min(mount.maxStamina, mount.stamina + 24 * dt);
      }

      if (charging) {
        this.applyMountChargeImpacts(mount);
      }

      this.playerX = mount.x;
      this.playerY = mount.y + spec.height * 0.65;
      this.playerZ = mount.z;
      this.onGround = !mount.flying && mount.y <= floorY + 0.12;
      this.wasAirborne = false;
      this.airbornePeakY = this.playerY;
      this.inWater = false;
      this.underwater = false;
      this.stamina = Math.min(this.getPlayerMaxStamina(), this.stamina + 16 * dt);
      if (prevUnderwater) {
        this.emit({ type: "water-submerge", submerged: false });
      }
      return;
    }

    // 2. Aquatic Megalodon 3D Ocean Mount (G5, G8)
    if (spec.aquatic) {
      const baseSpeed = (wantsSprint ? spec.runSpeed : spec.walkSpeed) * (charging ? 1.5 : 1.0);
      const moveDist = baseSpeed * dt;
      const candidate = computeIslandBoundaryPush(
        mount.x + (sinY * nf + cosY * ns) * moveDist,
        mount.z + (cosY * nf - sinY * ns) * moveDist,
      );
      const candGroundY = sampleTerrainHeight(candidate.x, candidate.z);
      if (candGroundY <= WATER_Y - 0.7) {
        mount.x = candidate.x;
        mount.z = candidate.z;
      }
      mount.speed = mag > 0.05 || charging ? baseSpeed : 0;
      const curGroundY = sampleTerrainHeight(mount.x, mount.z);
      const swimVert = computeUnderwaterVerticalStep(
        mount.y,
        curGroundY,
        this.playerPitch,
        nf,
        baseSpeed * 0.75,
        input.jumpHeld === true || input.jumpPressed,
        input.diveHeld === true,
        dt,
      );
      mount.y = Math.min(WATER_Y - 0.85, Math.max(curGroundY + 0.45, swimVert.y));
      mount.vy = 0;

      if (wantsSprint && !charging) {
        mount.stamina = Math.max(0, mount.stamina - 14 * dt);
      } else {
        mount.stamina = Math.min(mount.maxStamina, mount.stamina + 20 * dt);
      }

      if (charging) {
        this.applyMountChargeImpacts(mount);
      }

      this.playerX = mount.x;
      this.playerY = mount.y + 0.35;
      this.playerZ = mount.z;
      this.onGround = false;
      this.wasAirborne = false;
      this.airbornePeakY = this.playerY;
      this.inWater = true;
      this.underwater = this.playerY <= WATER_Y - 1.1;
      if (this.underwater !== prevUnderwater) {
        this.emit({ type: "water-submerge", submerged: this.underwater });
      }
      this.stamina = Math.min(this.getPlayerMaxStamina(), this.stamina + 16 * dt);

      const swimStride = 3.2;
      const moved = Math.hypot(mount.x - prevX, mount.z - prevZ);
      if (moved < 0.005) {
        this.footstepAccum = Math.min(this.footstepAccum, swimStride * 0.65);
      } else {
        this.footstepAccum += moved;
        if (this.footstepAccum >= swimStride) {
          this.footstepAccum %= swimStride;
          this.emit({
            type: "footstep",
            surface: "swim",
            mounted: true,
            gait: "swim",
            mountWeight: "heavy",
          });
        }
      }
      return;
    }

    // 3. Terrestrial Mount Movement
    const baseSpeed = wantsSprint ? spec.runSpeed : spec.walkSpeed;
    const speedMult = charging ? 1.45 : 1.0;

    const moveDist = baseSpeed * speedMult * dt;
    const nextPos = this.resolveObstacleCollisions(
      mount.x + (sinY * nf + cosY * ns) * moveDist,
      mount.z + (cosY * nf - sinY * ns) * moveDist,
      Math.min(1.4, spec.radius * 0.75),
    );
    mount.x = nextPos.x;
    mount.z = nextPos.z;
    mount.speed = mag > 0.05 || charging ? baseSpeed * speedMult : 0;

    if (wantsSprint && !charging) {
      mount.stamina = Math.max(0, mount.stamina - 16 * dt);
    } else {
      mount.stamina = Math.min(mount.maxStamina, mount.stamina + 20 * dt);
    }

    const groundY = sampleTerrainHeight(mount.x, mount.z);
    const floorY = Math.max(groundY, WATER_Y - spec.height * 0.42);
    if (input.jumpPressed && mount.y <= floorY + 0.05 && mount.stamina >= 12) {
      mount.vy = mount.species === "raptor" ? 11.2 : 7.8;
      mount.stamina = Math.max(0, mount.stamina - 12);
    }
    if (mount.vy !== 0 || mount.y > floorY + 0.01) {
      mount.vy -= GRAVITY * dt;
      mount.y += mount.vy * dt;
      if (mount.y <= floorY) {
        mount.y = floorY;
        mount.vy = 0;
      }
    } else {
      mount.y = floorY;
    }

    if (charging) {
      this.applyMountChargeImpacts(mount);
    }

    this.playerX = mount.x;
    this.playerY = mount.y + spec.height * 0.65;
    this.playerZ = mount.z;
    this.onGround = mount.y <= floorY + 0.05;
    this.wasAirborne = false;
    this.airbornePeakY = this.playerY;
    this.inWater = groundY < WATER_Y - 0.05;
    this.underwater = false;
    this.stamina = Math.min(this.getPlayerMaxStamina(), this.stamina + 16 * dt);

    if (this.onGround || this.inWater) {
      const mountWeight: MountFootstepWeight =
        mount.species === "raptor" || mount.species === "parasaur" || mount.species === "carno"
          ? "light"
          : "heavy";
      const stride = mountWeight === "light" ? 2.3 : 2.9;
      const moved = Math.hypot(mount.x - prevX, mount.z - prevZ);
      if (moved < 0.005) {
        this.footstepAccum = Math.min(this.footstepAccum, stride * 0.65);
      } else {
        this.footstepAccum += moved;
        if (this.footstepAccum >= stride) {
          this.footstepAccum %= stride;
          const surface: FootstepSurface = this.inWater
            ? "water"
            : this.detectGroundFootstepSurface(mount.x, mount.z, mount.y);
          this.emit({
            type: "footstep",
            surface,
            mounted: true,
            gait: this.sprinting ? "sprint" : "walk",
            mountWeight,
          });
        }
      }
    }
  }

  private applyMountChargeImpacts(mount: MutableDino): void {
    const spec = DINO_SPECIES_SPECS[mount.species];
    const mountDmg = this.getDinoAttackDamage(mount);
    const dmgScale = mount.species === "pteranodon" ? 2.2 : 1.4;
    for (const target of this.dinos) {
      if (target.id === mount.id || target.tamed || target.aiState === "dead") {
        continue;
      }
      const dist = Math.hypot(target.x - mount.x, target.z - mount.z);
      if (dist <= spec.radius + DINO_SPECIES_SPECS[target.species].radius + 1.8) {
        const postHitState = this.damageDino(
          target,
          mountDmg * dmgScale,
          24,
          true,
          mount.x,
          mount.z,
          mount,
        );
        if (mount.species === "carno" && postHitState !== "dead") {
          target.bleedTimer = Math.max(target.bleedTimer, 5.0);
        }
        if ((mount.species === "trike" || mount.species === "carno") && postHitState !== "dead") {
          const pushed = this.resolveObstacleCollisions(
            target.x + Math.sin(mount.yaw) * 2.6,
            target.z + Math.cos(mount.yaw) * 2.6,
            Math.min(1.4, DINO_SPECIES_SPECS[target.species].radius * 0.72),
          );
          target.x = pushed.x;
          target.z = pushed.z;
          target.y = Math.max(
            sampleTerrainHeight(target.x, target.z),
            WATER_Y - DINO_SPECIES_SPECS[target.species].height * 0.4,
          );
        }
        mount.chargeTimer = 0;
        break;
      }
    }

    if (mount.species === "trike") {
      for (const node of this.nodes) {
        if (node.depleted || (node.kind !== "berry-bush" && node.kind !== "palm-tree")) {
          continue;
        }
        if (Math.hypot(node.x - mount.x, node.z - mount.z) <= spec.radius + 1.9) {
          this.harvestNodeForMount(node, mount);
        }
      }
    }
  }

  private stepVitalsAndTemperature(dt: number): boolean {
    this.nearFire = this.structures.some(
      (s) =>
        (s.kind === "campfire" || s.kind === "refining-forge") &&
        s.lit &&
        Math.hypot(s.x - this.playerX, s.z - this.playerZ) <= 9,
    );

    const shelterEval = evaluateShelterStatus(
      this.playerX,
      this.playerY,
      this.playerZ,
      this.structures,
    );
    this.sheltered = shelterEval.sheltered;
    this.hasHomeShelter = shelterEval.hasHomeShelter;

    // Smooth sinusoidal 24h ambient temperature curve: 26°C at 13:00 (780m), 7°C at 01:00 (60m)
    const phaseRad = ((this.timeMinutes - 780) / DAY_MINUTES) * Math.PI * 2;
    let temp = 16.5 + 9.5 * Math.cos(phaseRad);
    temp -= Math.max(0, this.playerY - 4) * 0.35;
    if (this.weather === "rain") {
      temp -= 4;
    }
    if (this.inWater || this.underwater) {
      temp -= 5; // Wet-cold penalty (G8)
    }
    const torchWarm =
      this.selectedSlot === 4 && this.hasTorch && this.toolDurability.torch > 0 && !this.underwater;
    if (this.nearFire || torchWarm) {
      temp += 14;
    }
    temp += shelterEval.warmthBonusC;
    if (this.hasFlakArmor) {
      temp += 5;
    } else if (this.hasHideArmor) {
      temp += 4;
    }
    // Home shelter insulation pulls extremes gently toward comfortable 21°C
    if (shelterEval.hasHomeShelter) {
      if (temp < 21) {
        temp = Math.min(21, temp + shelterEval.hypoInsulation * 0.04);
      } else if (temp > 28) {
        temp = Math.max(24, temp - shelterEval.hyperInsulation * 0.05);
      }
    }
    this.temperatureC = Math.round(temp * 10) / 10;

    const isCold = this.temperatureC < 12;
    const isHot = this.temperatureC > 31;
    if (isCold && this.shiverCooldown <= 0) {
      this.shiverCooldown = 8.0;
      this.emit({ type: "status-shiver" });
    }

    const foodDrain = (this.sprinting || isCold ? 0.36 : 0.18) * dt;
    const waterDrain = ((this.sprinting ? 0.42 : 0.24) + (isHot ? 0.38 : 0)) * dt;
    this.food = Math.max(0, this.food - foodDrain);
    this.water = Math.max(0, this.water - waterDrain);

    // Rain outdoors gently replenishes water & waterskin charges
    if (this.weather === "rain" && !this.sheltered) {
      this.water = Math.min(PLAYER_MAX_WATER, this.water + 3.5 * dt);
      if (this.hasWaterskin && this.waterskinCharges < MAX_WATERSKIN_CHARGES) {
        this.rainWaterskinTimer += dt;
        if (this.rainWaterskinTimer >= 6) {
          this.rainWaterskinTimer -= 6;
          this.waterskinCharges = Math.min(MAX_WATERSKIN_CHARGES, this.waterskinCharges + 1);
          this.invalidateHotbar();
        }
      }
    }

    // Oxygen vital & suffocation (G8)
    const oxyStep = stepOxygenVital(this.oxygen, this.getPlayerMaxOxygen(), this.underwater, dt);
    this.oxygen = oxyStep.oxygen;

    // Player Torpor recovery / unconsciousness (G1)
    if (this.venomTimer > 0) {
      this.addPlayerTorpor(4 * dt);
    } else if (this.isUnconscious) {
      this.torpor = Math.max(0, this.torpor - 9 * dt);
      if (this.torpor <= 0) {
        this.isUnconscious = false;
        this.showToast("Regained consciousness!", "info", 2.4);
      }
    } else if (this.torpor > 0) {
      this.torpor = Math.max(0, this.torpor - 4 * dt);
    }

    let hpDelta = 0;
    if (this.venomTimer > 0) {
      this.venomTimer = Math.max(0, this.venomTimer - dt);
      hpDelta -= 2.2 * dt;
    }
    if (this.playerBleedTimer > 0) {
      this.playerBleedTimer = Math.max(0, this.playerBleedTimer - dt);
      hpDelta -= 3.0 * dt;
    }
    if (oxyStep.suffocationDamage > 0) {
      hpDelta -= oxyStep.suffocationDamage;
    }
    if (this.food <= 0 || this.water <= 0) {
      hpDelta -= 1.2 * dt;
    }
    if (isCold) {
      hpDelta -= 0.6 * dt;
    }
    if (hpDelta === 0 && this.food > 25 && this.water > 25) {
      hpDelta = (this.nearFire || this.sheltered ? 2.2 : 0.8) * dt;
    }

    if (hpDelta < 0) {
      this.applyPlayerDamage(-hpDelta, this.venomTimer > 0, false, false);
    } else if (hpDelta > 0) {
      this.hp = Math.min(this.getPlayerMaxHp(), this.hp + hpDelta);
    }
    return this.mode === "playing";
  }

  private addPlayerTorpor(amount: number): void {
    if (amount <= 0 || this.mode !== "playing") {
      return;
    }
    this.torpor = Math.min(PLAYER_MAX_TORPOR, this.torpor + amount);
    if (!this.isUnconscious && this.torpor >= PLAYER_KO_TORPOR_THRESHOLD) {
      this.isUnconscious = true;
      if (this.mountedDinoId !== null) {
        this.dismountDino();
      }
      if (this.placementKind !== null) {
        this.cancelPlacement();
      }
      this.showToast("Overwhelmed by Torpor — knocked unconscious!", "warn", 3.6);
    }
  }

  private applyPlayerDamage(
    rawAmount: number,
    venom: boolean,
    playSound = true,
    armorApplies = true,
  ): void {
    if (this.mode !== "playing") {
      return;
    }
    const mult = !armorApplies ? 1.0 : this.hasFlakArmor ? 0.45 : this.hasHideArmor ? 0.65 : 1.0;
    const amount = rawAmount * mult;
    this.hp = Math.max(0, this.hp - amount);
    if (playSound && amount >= 2) {
      this.hurtFlash = Math.min(1, this.hurtFlash + 0.65);
      this.emit({ type: "player-hurt", venom });
    }
    if (this.hp <= 0) {
      this.handlePlayerDeath();
    }
  }

  private handlePlayerDeath(): void {
    if (this.mode === "dead") {
      return;
    }
    if (this.projectiles.length > 0) {
      this.projectiles.length = 0;
      this.invalidateProjectiles();
    }
    this.playerKnockVx = 0;
    this.playerKnockVz = 0;
    this.isUnconscious = false;
    this.torpor = 0;
    this.crouching = false;

    if (this.placementKind !== null) {
      const pendingCosts =
        this.placementChargedCosts ??
        computeModularBuildCosts(this.placementKind, this.placementPaidTier);
      this.refundCosts(pendingCosts);
      this.placementKind = null;
      this.placementPos = null;
      this.placementValid = false;
      this.placementSnapped = false;
      this.placementPaidTier = this.placementTier;
      this.placementYawOffset = 0;
      this.placementChargedCosts = null;
    }

    if (this.mountedDinoId !== null) {
      const mount = this.dinos.find((d) => d.id === this.mountedDinoId);
      if (mount && mount.aiState !== "dead" && mount.hp > 0) {
        mount.aiState = mount.whistleOrder === "stay" ? "stay" : "follow";
        mount.speed = 0;
        mount.chargeTimer = 0;
        mount.flying = false;
      }
      this.mountedDinoId = null;
    }

    this.mode = "dead";
    this.activeOverlay = "none";
    this.activeContainerId = null;
    this.stats.deaths += 1;

    const dropped = createEmptyResources();
    let droppedCount = 0;
    if (this.deathBeacon.active) {
      for (const key of ALL_RESOURCE_IDS) {
        const prev = this.deathBeacon.dropped[key];
        if (prev > 0) {
          dropped[key] += prev;
          droppedCount += prev;
        }
      }
    }
    let resourcesChanged = false;
    for (const key of ALL_RESOURCE_IDS) {
      if (key === "artifact") {
        continue;
      }
      const qty = Math.floor(this.resources[key] * 0.5);
      if (qty > 0) {
        this.resources[key] -= qty;
        dropped[key] += qty;
        droppedCount += qty;
        resourcesChanged = true;
      }
    }
    if (resourcesChanged) {
      this.invalidateResources();
    }
    if (droppedCount > 0) {
      this.deathBeacon = {
        x: this.playerX,
        y: Math.max(sampleTerrainHeight(this.playerX, this.playerZ), WATER_Y),
        z: this.playerZ,
        active: true,
        remainingSeconds: DEATH_BEACON_DURATION_SECONDS,
        dropped,
      };
    }

    this.emit({ type: "player-death" });
    this.showToast("You died! Respawn to reclaim your green Death Beacon.", "warn", 4.5);
    this.saveToStorage();
  }

  // ============================================================================
  // Player Actions (Combat, Gathering, Eating, Taming, Mounting, Interact)
  // ============================================================================

  private handlePlayerActions(input: SimInputFrame): void {
    // Placement confirmation
    if (this.placementKind !== null) {
      if (input.primaryPressed) {
        this.confirmPlacement();
      }
      return;
    }

    // Mounted controls
    if (this.mountedDinoId !== null) {
      if (input.mountOrSedativePressed) {
        this.dismountDino();
        return;
      }
      if (input.primaryPressed) {
        this.performMountPrimaryAttack();
      } else if (input.secondaryPressed || input.specialPressed) {
        this.performMountSpecial();
      }
      return;
    }

    // Context interact (X / R)
    if (input.interactPressed) {
      this.handleContextInteract();
    }

    // Context-gated demolish vs. Mount / Feed Sedative (Y / Q)
    if (input.demolishPressed || input.mountOrSedativePressed) {
      this.refreshEnvironmentAndPrompts();
      const nearbyMount = this.findNearbyTamedMount(6.4);
      const hasNearbySaddledMount = nearbyMount !== null && nearbyMount.saddled;
      const canDemolishFromPrompt =
        this.prompt.kind === "demolish-structure" ||
        ((this.prompt.kind === "storage-box" ||
          this.prompt.kind === "station" ||
          this.prompt.kind === "door" ||
          this.prompt.kind === "campfire") &&
          !hasNearbySaddledMount);

      if (input.demolishPressed && canDemolishFromPrompt) {
        this.demolishNearestStructure(this.prompt.targetId);
      } else if (input.mountOrSedativePressed) {
        this.handleMountOrSedative();
      }
    }

    // Primary attack / harvest / shoot / eat / throw bola
    if ((input.primaryPressed || input.primaryHeld) && this.attackCooldown <= 0) {
      this.handlePrimaryUse(input.primaryPressed, input.aimDrawProgress);
    }

    // Secondary action: throw Wooden Spear (Pike is melee-only and never thrown)
    if (input.secondaryPressed && this.attackCooldown <= 0) {
      const tool = this.getActiveTool();
      if (tool === "wooden-spear" && this.spearCount > 0) {
        this.firePlayerProjectile("spear", 30, Math.round(56 * this.getMeleeMultiplier()), 8);
        this.spearCount -= 1;
        this.invalidateHotbar();
        this.attackCooldown = 0.52;
        this.swingProgress = 1;
      }
    }
  }

  private handlePrimaryUse(isPress: boolean, aimDrawProgress?: number): void {
    const tool = this.getActiveTool();
    const draw = clamp(aimDrawProgress ?? 1, 0, 1, 1);
    const drawSpeedMult = 0.45 + 0.55 * draw;
    const drawPowerMult = 0.4 + 0.6 * draw;

    if (tool === "food") {
      if (!isPress) {
        return;
      }
      this.eatFoodRation();
      return;
    }

    if (tool === "bola") {
      if (!isPress) {
        return;
      }
      if (this.underwater) {
        this.showToast("Cannot throw a Bola underwater!", "warn", 2.0);
        return;
      }
      if (this.bolaCount <= 0) {
        this.showToast("Out of Bolas! Craft more in Codex Menu.", "warn", 2.0);
        return;
      }
      this.bolaCount -= 1;
      this.invalidateHotbar();
      this.firePlayerProjectile("bola", 24, 0, 0);
      this.attackCooldown = 0.55;
      this.swingProgress = 1;
      return;
    }

    if (tool === "slingshot") {
      if (!isPress) {
        return;
      }
      if (this.underwater) {
        this.showToast("Slingshot cannot fire underwater! Craft a Crossbow.", "warn", 2.2);
        return;
      }
      if (this.resources.stone <= 0) {
        this.showToast("Out of Stones for Slingshot!", "warn", 2.0);
        return;
      }
      const broken = this.toolDurability.slingshot <= 0;
      const durMult = broken ? 0.5 : 1.0;
      this.resources.stone -= 1;
      this.invalidateResources();
      this.wearTool("slingshot", 2.0);
      this.firePlayerProjectile(
        "stone",
        32 * drawSpeedMult * durMult,
        Math.round(16 * drawPowerMult * durMult),
        Math.round(48 * drawPowerMult * durMult),
      );
      if (broken) {
        this.showToast("Slingshot broken — repair in Codex!", "warn", 2.4);
      }
      this.attackCooldown = 0.5;
      this.swingProgress = 1;
      return;
    }

    if (tool === "tranq-bow") {
      if (!isPress) {
        return;
      }
      if (this.underwater) {
        this.showToast("Tranq Bow cannot fire underwater! Craft a Crossbow.", "warn", 2.2);
        return;
      }
      if (this.tranqArrowCount <= 0) {
        this.showToast("Out of Tranq Arrows! Craft more in Codex Menu.", "warn", 2.4);
        return;
      }
      const broken = this.toolDurability["tranq-bow"] <= 0;
      const durMult = broken ? 0.5 : 1.0;
      this.tranqArrowCount -= 1;
      this.invalidateHotbar();
      this.wearTool("tranq-bow", 2.0);
      this.firePlayerProjectile(
        "tranq-arrow",
        42 * drawSpeedMult * durMult,
        Math.round(22 * drawPowerMult * durMult),
        Math.round(135 * drawPowerMult * durMult),
      );
      if (broken) {
        this.showToast("Tranq Bow broken — repair in Codex!", "warn", 2.4);
      }
      this.attackCooldown = 0.55;
      this.swingProgress = 1;
      return;
    }

    if (tool === "crossbow") {
      if (!isPress) {
        return;
      }
      if (this.tranqArrowCount <= 0) {
        this.showToast("Out of Tranq Arrows! Craft more in Codex Menu.", "warn", 2.4);
        return;
      }
      this.tranqArrowCount -= 1;
      this.invalidateHotbar();
      const broken = this.toolDurability.crossbow <= 0;
      const durMult = broken ? 0.5 : 1.0;
      this.wearTool("crossbow", 1.2);
      // Crossbow fires underwater and delivers 1.5× Tranq Bow torpor (202) at full draw!
      this.firePlayerProjectile(
        "tranq-arrow",
        48 * drawSpeedMult * durMult,
        Math.round(34 * drawPowerMult * durMult),
        Math.round(202 * drawPowerMult * durMult),
      );
      if (broken) {
        this.showToast("Crossbow broken — repair in Codex!", "warn", 2.4);
      }
      this.attackCooldown = 0.58;
      this.swingProgress = 1;
      return;
    }

    // Melee swing (fists, stone/metal pick, stone/metal hatchet, spear, pike, club, torch)
    const exhaustedSwing = this.stamina <= 4;
    this.swingProgress = 1;
    this.attackCooldown = tool === "wooden-spear" || tool === "pike" ? 0.38 : 0.42;
    this.stamina = Math.max(0, this.stamina - 4);
    if (exhaustedSwing) {
      this.addPlayerTorpor(8);
    }
    this.emit({ type: "weapon-swing", tool });

    const meleeRange = tool === "pike" ? 4.8 : tool === "wooden-spear" ? 4.4 : 3.4;
    const isBrokenTool = DURABLE_TOOLS.includes(tool) && this.toolDurability[tool] <= 0;
    const durMult = isBrokenTool ? 0.5 : 1.0;

    // 1. Check melee hit against live wild dinos first
    const hitDino = this.findAimedDino(meleeRange, 0.72, true);
    if (hitDino) {
      const { damage, torpor } = this.getMeleeStats(tool);
      const meleeMult = this.getMeleeMultiplier() * durMult;
      this.wearTool(tool, tool.startsWith("metal-") || tool === "pike" ? 1.2 : 2.0);
      const postHitState = this.damageDino(
        hitDino,
        Math.round(damage * meleeMult),
        Math.round(torpor * meleeMult),
        true,
        this.playerX,
        this.playerZ,
      );
      // Subtle melee knockback on Spear/Pike/Club against aggressive/defensive small & medium non-boss dinos
      const hitSpec = DINO_SPECIES_SPECS[hitDino.species];
      if (
        (tool === "wooden-spear" || tool === "pike" || tool === "wooden-club") &&
        postHitState !== "dead" &&
        postHitState !== "unconscious" &&
        !hitDino.isBoss &&
        !hitSpec.aquatic &&
        hitDino.bolaTimer <= 0 &&
        hitSpec.radius <= 1.25 &&
        (hitSpec.temperament === "aggressive" || hitSpec.temperament === "defensive")
      ) {
        const kbDx = hitDino.x - this.playerX;
        const kbDz = hitDino.z - this.playerZ;
        const kbLen = Math.max(0.05, Math.hypot(kbDx, kbDz));
        const pushDist = tool === "pike" ? 1.5 : 1.35;
        const pushed = this.resolveObstacleCollisions(
          hitDino.x + (kbDx / kbLen) * pushDist,
          hitDino.z + (kbDz / kbLen) * pushDist,
          Math.min(1.4, hitSpec.radius * 0.72),
        );
        hitDino.x = pushed.x;
        hitDino.z = pushed.z;
        hitDino.y = Math.max(
          sampleTerrainHeight(hitDino.x, hitDino.z),
          WATER_Y - hitSpec.height * 0.4,
        );
      }
      if (isBrokenTool) {
        this.showToast("Tool broken (50% power) — repair in Codex!", "warn", 2.2);
      }
      this.maybeSnapWoodenSpear(tool);
      return;
    }

    // 2. Check melee harvest against dead wild dino carcasses (never snaps Wooden Spear)
    const hitCarcass = this.findAimedCarcass(meleeRange + 0.5);
    if (hitCarcass) {
      this.wearTool(tool, tool.startsWith("metal-") ? 1.2 : 1.8);
      this.harvestCarcass(hitCarcass, tool, false);
      if (isBrokenTool) {
        this.showToast("Tool broken (50% yield) — repair in Codex!", "warn", 2.2);
      }
      return;
    }

    // 3. Check melee harvest against resource nodes (never snaps Wooden Spear on berry bushes)
    const hitNode = this.findAimedNode(3.6);
    if (hitNode) {
      this.wearTool(tool, tool.startsWith("metal-") ? 1.2 : 1.8);
      this.harvestNode(hitNode, tool);
      if (isBrokenTool) {
        this.showToast("Tool broken (50% yield) — repair in Codex!", "warn", 2.2);
      }
      if (hitNode.kind !== "berry-bush") {
        this.maybeSnapWoodenSpear(tool);
      }
    }
  }

  private maybeSnapWoodenSpear(tool: ToolTierId): void {
    if (tool !== "wooden-spear" || this.spearCount <= 0) {
      return;
    }
    if (this.nextRandom() < 0.08) {
      this.spearCount = Math.max(0, this.spearCount - 1);
      this.invalidateHotbar();
      this.emit({ type: "spear-break" });
      this.showToast("Your Wooden Spear snapped!", "warn", 2.4);
    }
  }

  private getMeleeStats(tool: ToolTierId): { readonly damage: number; readonly torpor: number } {
    switch (tool) {
      case "pike":
        return { damage: 68, torpor: 6 };
      case "wooden-spear":
        return { damage: 34, torpor: 4 };
      case "wooden-club":
        return { damage: 10, torpor: 46 };
      case "metal-hatchet":
        return { damage: 36, torpor: 8 };
      case "metal-pick":
        return { damage: 32, torpor: 8 };
      case "stone-hatchet":
        return { damage: 22, torpor: 6 };
      case "stone-pick":
        return { damage: 18, torpor: 6 };
      case "torch":
        return { damage: 15, torpor: 4 };
      default:
        return { damage: 8, torpor: 14 };
    }
  }

  private drinkWaterskin(): boolean {
    if (!this.hasWaterskin || this.waterskinCharges <= 0) {
      this.showToast("Waterskin is empty! Wade into water or rain to refill.", "warn", 2.2);
      return false;
    }
    this.waterskinCharges -= 1;
    this.invalidateHotbar();
    this.water = Math.min(PLAYER_MAX_WATER, this.water + 45);
    this.attackCooldown = 0.4;
    this.emit({ type: "drink-water" });
    this.showToast(
      `Drank from Waterskin (+45 Water, ${String(this.waterskinCharges)}/${String(MAX_WATERSKIN_CHARGES)} left)`,
      "gain",
      2.2,
    );
    return true;
  }

  private eatFoodRation(): void {
    const hasFood = this.resources.cookedMeat > 0 || this.resources.sweetberry > 0;
    if (
      this.hasWaterskin &&
      this.waterskinCharges > 0 &&
      ((this.water < 50 && this.water <= this.food) || (!hasFood && this.water < PLAYER_MAX_WATER))
    ) {
      this.drinkWaterskin();
      return;
    }
    if (this.resources.cookedMeat > 0) {
      this.resources.cookedMeat -= 1;
      this.invalidateResources();
      this.food = Math.min(PLAYER_MAX_FOOD, this.food + 45);
      this.hp = Math.min(this.getPlayerMaxHp(), this.hp + 20);
      this.attackCooldown = 0.45;
      this.emit({ type: "eat-food" });
      this.showToast("Ate Cooked Meat (+45 Food, +20 HP)", "gain", 2.0);
    } else if (this.resources.sweetberry > 0) {
      this.resources.sweetberry -= 1;
      this.invalidateResources();
      this.food = Math.min(PLAYER_MAX_FOOD, this.food + 12);
      this.water = Math.min(PLAYER_MAX_WATER, this.water + 4);
      this.attackCooldown = 0.32;
      this.emit({ type: "eat-food" });
      this.showToast("Ate Sweetberry (+12 Food, +4 Water)", "gain", 1.8);
    }
  }

  private harvestCarcass(dino: MutableDino, tool: ToolTierId, carnivoreMount: boolean): void {
    if (dino.aiState !== "dead" || dino.carcassRemaining <= 0) {
      return;
    }
    const spec = DINO_SPECIES_SPECS[dino.species];
    const sizeScale = Math.max(1, Math.min(4, Math.round(spec.baseHp / 120)));
    const metalMult = tool === "metal-pick" || tool === "metal-hatchet" ? 2.2 : 1;
    const durMult =
      !carnivoreMount && DURABLE_TOOLS.includes(tool) && this.toolDurability[tool] <= 0 ? 0.5 : 1;
    const meleeMult = carnivoreMount ? 1 : this.getMeleeMultiplier() * metalMult * durMult;

    let meatGain: number;
    let hideGain: number;
    if (carnivoreMount) {
      meatGain = Math.round(3 * sizeScale);
      hideGain = Math.round(2 * sizeScale);
    } else if (tool === "stone-pick" || tool === "metal-pick") {
      meatGain = Math.max(2, Math.round(2 * sizeScale * meleeMult));
      hideGain = Math.max(1, Math.round(1 * sizeScale * meleeMult));
    } else if (tool === "stone-hatchet" || tool === "metal-hatchet") {
      meatGain = Math.max(1, Math.round(1 * sizeScale * meleeMult));
      hideGain = Math.max(2, Math.round(2 * sizeScale * meleeMult));
    } else {
      meatGain = Math.max(1, Math.round(1 * sizeScale * meleeMult));
      hideGain = Math.max(1, Math.round(1 * sizeScale * meleeMult));
    }

    const stepDeplete = carnivoreMount ? 0.5 : 0.34;
    dino.carcassRemaining = Math.max(
      0,
      Math.round((dino.carcassRemaining - stepDeplete) * 100) / 100,
    );
    const depleted = dino.carcassRemaining <= 0.01;
    if (depleted) {
      dino.carcassRemaining = 0;
      dino.carcassDecayTimer = 0;
      dino.respawnTimer = 90;
    }

    this.resources.rawMeat += meatGain;
    this.resources.hide += hideGain;
    this.invalidateResources();
    this.pushHarvestFeed("rawMeat", meatGain);
    this.pushHarvestFeed("hide", hideGain);
    this.awardXp(5);
    this.emit({ type: "carcass-harvest", species: dino.species, depleted });
    this.showToast(
      `+${String(meatGain)} Raw Meat, +${String(hideGain)} Hide${depleted ? " (Carcass cleared)" : ""}`,
      "gain",
      2.0,
    );
  }

  private harvestNode(node: MutableNode, tool: ToolTierId): void {
    const isMetalTool = tool === "metal-pick" || tool === "metal-hatchet";
    const durMult = DURABLE_TOOLS.includes(tool) && this.toolDurability[tool] <= 0 ? 0.5 : 1.0;
    const damage = tool === "fists" ? 18 : isMetalTool ? 38 : 26;
    const yieldMult = this.getMeleeMultiplier() * (isMetalTool ? 2.2 : 1.0) * durMult;
    const scaleQty = (base: number): number => Math.max(1, Math.round(base * yieldMult));

    node.hp = Math.max(0, node.hp - damage);
    node.hitShake = 1;
    const depleted = node.hp <= 0;
    if (depleted) {
      node.depleted = true;
      node.respawnTimer = NODE_RESPAWN_SECONDS;
    }
    this.cachedNodeSnapshots = null;

    if (node.kind === "palm-tree") {
      if (tool === "fists") {
        const thatchGain = scaleQty(3);
        const woodGain = scaleQty(1);
        this.resources.thatch += thatchGain;
        this.resources.wood += woodGain;
        this.invalidateResources();
        this.pushHarvestFeed("thatch", thatchGain);
        this.pushHarvestFeed("wood", woodGain);
        this.applyPlayerDamage(2, false, false, false);
        if (!this.isPlayingMode()) {
          this.emit({ type: "harvest-hit", kind: node.kind, depleted });
          return;
        }
        this.hurtFlash = Math.max(this.hurtFlash, 0.25);
        this.emit({ type: "punch-bruise" });
        this.showToast(
          `+${String(thatchGain)} Thatch, +${String(woodGain)} Wood (Bruised knuckles -2 HP!)`,
          "gain",
          2.0,
        );
      } else if (tool === "stone-hatchet" || tool === "metal-hatchet") {
        const woodGain = scaleQty(4);
        const thatchGain = scaleQty(2);
        this.resources.wood += woodGain;
        this.resources.thatch += thatchGain;
        this.pushHarvestFeed("wood", woodGain);
        this.pushHarvestFeed("thatch", thatchGain);
        this.showToast(`+${String(woodGain)} Wood, +${String(thatchGain)} Thatch`, "gain", 1.8);
      } else {
        const thatchGain = scaleQty(5);
        const woodGain = scaleQty(2);
        this.resources.thatch += thatchGain;
        this.resources.wood += woodGain;
        this.pushHarvestFeed("thatch", thatchGain);
        this.pushHarvestFeed("wood", woodGain);
        this.showToast(`+${String(thatchGain)} Thatch, +${String(woodGain)} Wood`, "gain", 1.8);
      }
      this.awardXp(6);
    } else if (node.kind === "metal-node") {
      if (tool === "metal-pick" || tool === "stone-pick") {
        const oreGain = scaleQty(tool === "metal-pick" ? 5 : 3);
        const stoneGain = scaleQty(2);
        this.resources.metalOre += oreGain;
        this.resources.stone += stoneGain;
        this.pushHarvestFeed("metalOre", oreGain);
        this.pushHarvestFeed("stone", stoneGain);
        this.showToast(`+${String(oreGain)} Metal Ore, +${String(stoneGain)} Stone`, "gain", 1.9);
      } else if (tool === "metal-hatchet" || tool === "stone-hatchet") {
        const stoneGain = scaleQty(4);
        const oreGain = scaleQty(1);
        this.resources.stone += stoneGain;
        this.resources.metalOre += oreGain;
        this.pushHarvestFeed("stone", stoneGain);
        this.pushHarvestFeed("metalOre", oreGain);
        this.showToast(`+${String(stoneGain)} Stone, +${String(oreGain)} Metal Ore`, "gain", 1.9);
      } else {
        const stoneGain = scaleQty(1);
        this.resources.stone += stoneGain;
        this.pushHarvestFeed("stone", stoneGain);
        this.showToast(`+${String(stoneGain)} Stone (Use a Pick for Metal Ore!)`, "info", 2.0);
      }
      this.awardXp(10);
    } else if (node.kind === "silica-pearl") {
      const pearlGain = Math.max(2, Math.round(3 * this.getMeleeMultiplier()));
      this.resources.silicaPearl += pearlGain;
      this.pushHarvestFeed("silicaPearl", pearlGain);
      this.showToast(`+${String(pearlGain)} Silica Pearl`, "gain", 1.8);
      this.awardXp(9);
    } else if (node.kind === "boulder") {
      if (tool === "stone-hatchet" || tool === "metal-hatchet") {
        const stoneGain = scaleQty(4);
        const flintGain = scaleQty(1);
        this.resources.stone += stoneGain;
        this.resources.flint += flintGain;
        this.pushHarvestFeed("stone", stoneGain);
        this.pushHarvestFeed("flint", flintGain);
        this.showToast(`+${String(stoneGain)} Stone, +${String(flintGain)} Flint`, "gain", 1.8);
      } else if (tool === "stone-pick" || tool === "metal-pick") {
        const flintGain = scaleQty(4);
        const stoneGain = scaleQty(2);
        this.resources.flint += flintGain;
        this.resources.stone += stoneGain;
        this.pushHarvestFeed("flint", flintGain);
        this.pushHarvestFeed("stone", stoneGain);
        this.showToast(`+${String(flintGain)} Flint, +${String(stoneGain)} Stone`, "gain", 1.8);
      } else {
        const stoneGain = scaleQty(2);
        const flintGain = scaleQty(1);
        this.resources.stone += stoneGain;
        this.resources.flint += flintGain;
        this.pushHarvestFeed("stone", stoneGain);
        this.pushHarvestFeed("flint", flintGain);
        this.showToast(`+${String(stoneGain)} Stone, +${String(flintGain)} Flint`, "gain", 1.8);
      }
      this.awardXp(7);
    } else if (node.kind === "berry-bush") {
      const fiberGain = scaleQty(4);
      const sweetGain = scaleQty(2);
      const drowsyGain = scaleQty(2);
      this.resources.fiber += fiberGain;
      this.resources.sweetberry += sweetGain;
      this.resources.drowsyberry += drowsyGain;
      this.pushHarvestFeed("fiber", fiberGain);
      this.pushHarvestFeed("sweetberry", sweetGain);
      this.pushHarvestFeed("drowsyberry", drowsyGain);
      this.showToast(
        `+${String(fiberGain)} Fiber, +${String(sweetGain)} Sweetberry, +${String(drowsyGain)} Drowsyberry`,
        "gain",
        1.8,
      );
      this.awardXp(5);
    } else {
      const stoneGain = scaleQty(2);
      const flintGain = scaleQty(1);
      this.resources.stone += stoneGain;
      this.resources.flint += flintGain;
      this.pushHarvestFeed("stone", stoneGain);
      this.pushHarvestFeed("flint", flintGain);
      this.showToast(`+${String(stoneGain)} Stone, +${String(flintGain)} Flint`, "gain", 1.8);
      this.awardXp(4);
    }

    this.invalidateResources();
    this.emit({ type: "harvest-hit", kind: node.kind, depleted });
  }

  private harvestNodeForMount(node: MutableNode, mount: MutableDino): void {
    const species = mount.species;
    const spec = DINO_SPECIES_SPECS[species];
    if (spec.diet !== "herbivore") {
      this.harvestNode(node, "stone-hatchet");
      this.awardDinoXp(mount, 6);
      return;
    }
    const hitDmg = species === "anky" || species === "trike" ? 45 : 35;
    node.hp = Math.max(0, node.hp - hitDmg);
    node.hitShake = 1;
    const depleted = node.hp <= 0;
    if (depleted) {
      node.depleted = true;
      node.respawnTimer = NODE_RESPAWN_SECONDS;
    }
    this.cachedNodeSnapshots = null;

    if (species === "anky" && (node.kind === "metal-node" || node.kind === "boulder")) {
      if (node.kind === "metal-node") {
        const oreGain = 12;
        const flintGain = 5;
        const stoneGain = 4;
        this.resources.metalOre += oreGain;
        this.resources.flint += flintGain;
        this.resources.stone += stoneGain;
        this.pushHarvestFeed("metalOre", oreGain);
        this.pushHarvestFeed("flint", flintGain);
        this.pushHarvestFeed("stone", stoneGain);
        this.showToast(
          `Ankylosaurus shattered +${String(oreGain)} Metal Ore, +${String(flintGain)} Flint!`,
          "gain",
          2.0,
        );
      } else {
        const flintGain = 8;
        const stoneGain = 6;
        this.resources.flint += flintGain;
        this.resources.stone += stoneGain;
        this.pushHarvestFeed("flint", flintGain);
        this.pushHarvestFeed("stone", stoneGain);
        this.showToast(
          `Ankylosaurus crushed +${String(flintGain)} Flint, +${String(stoneGain)} Stone!`,
          "gain",
          2.0,
        );
      }
      this.awardXp(10);
      this.awardDinoXp(mount, 8);
    } else if (node.kind === "berry-bush") {
      const mult =
        species === "stego" && mount.plateMode === "sharpened"
          ? 3.0
          : species === "trike"
            ? 2.5
            : 2.0;
      const fiberGain = Math.round(4 * mult);
      const sweetGain = Math.round(2 * mult);
      const drowsyGain = Math.round(2 * mult);
      this.resources.fiber += fiberGain;
      this.resources.sweetberry += sweetGain;
      this.resources.drowsyberry += drowsyGain;
      this.pushHarvestFeed("fiber", fiberGain);
      this.pushHarvestFeed("sweetberry", sweetGain);
      this.pushHarvestFeed("drowsyberry", drowsyGain);
      this.awardXp(7);
      this.awardDinoXp(mount, 6);
      this.showToast(
        `${spec.label} gathered +${String(sweetGain)} Sweetberry, +${String(drowsyGain)} Drowsyberry, +${String(fiberGain)} Fiber!`,
        "gain",
        1.8,
      );
    } else if (node.kind === "palm-tree") {
      let thatchGain = species === "trike" ? 8 : 5;
      let woodGain = species === "trike" ? 4 : 2;
      if (species === "stego") {
        if (mount.plateMode === "hardened") {
          woodGain = 9;
          thatchGain = 3;
        } else if (mount.plateMode === "heavy") {
          thatchGain = 10;
          woodGain = 3;
        }
      }
      this.resources.thatch += thatchGain;
      this.resources.wood += woodGain;
      this.pushHarvestFeed("thatch", thatchGain);
      this.pushHarvestFeed("wood", woodGain);
      this.awardXp(7);
      this.awardDinoXp(mount, 6);
      this.showToast(
        `${spec.label} smashed +${String(thatchGain)} Thatch, +${String(woodGain)} Wood!`,
        "gain",
        1.8,
      );
    } else {
      this.resources.stone += 3;
      this.resources.flint += 2;
      this.pushHarvestFeed("stone", 3);
      this.pushHarvestFeed("flint", 2);
      this.awardXp(5);
      this.awardDinoXp(mount, 5);
    }

    this.invalidateResources();
    this.emit({ type: "harvest-hit", kind: node.kind, depleted });
  }

  private firePlayerProjectile(
    kind: ProjectileKind,
    speed: number,
    damage: number,
    torporDamage: number,
  ): void {
    const cosPitch = Math.cos(this.playerPitch);
    const dirX = Math.sin(this.playerYaw) * cosPitch;
    const dirY = Math.sin(this.playerPitch);
    const dirZ = Math.cos(this.playerYaw) * cosPitch;
    const upwardArc = kind === "tranq-arrow" ? 0.6 : kind === "bola" ? 1.5 : 1.25;
    this.pushProjectile({
      id: `proj-${String(this.nextEntityId++)}`,
      kind,
      fromPlayer: true,
      x: this.playerX + dirX * 0.8,
      y: this.playerY + this.getPlayerEyeHeight() - 0.1 + dirY * 0.8,
      z: this.playerZ + dirZ * 0.8,
      vx: dirX * speed,
      vy: dirY * speed + upwardArc,
      vz: dirZ * speed,
      age: 0,
      damage,
      torporDamage,
    });
    this.emit({ type: "projectile-fire", kind });
  }

  private handleContextInteract(): void {
    this.refreshEnvironmentAndPrompts();
    const p = this.prompt;
    if (p.kind === "death-beacon" && this.deathBeacon.active) {
      for (const key of ALL_RESOURCE_IDS) {
        this.resources[key] += this.deathBeacon.dropped[key];
      }
      this.invalidateResources();
      this.deathBeacon.active = false;
      this.deathBeacon.remainingSeconds = 0;
      this.deathBeacon.dropped = createEmptyResources();
      this.emit({ type: "beacon-loot" });
      this.showToast("Recovered all items from your Death Beacon!", "gain", 3.0);
      return;
    }

    if (p.kind === "field-journal" && p.targetId) {
      this.discoverFieldJournalDirect(p.targetId);
      return;
    }

    if (p.kind === "artifact-pedestal" && this.artifactCaveReady) {
      if (!isInsideArtifactCave(this.playerX, this.playerZ)) {
        this.showToast("Enter the Artifact Cave chamber to claim the Artifact!", "warn", 2.4);
        return;
      }
      this.artifactCaveReady = false;
      this.artifactCaveRespawn = ARTIFACT_CAVE_RESPAWN_SECONDS;
      this.resources.artifact += 1;
      this.invalidateResources();
      this.pushHarvestFeed("artifact", 1);
      this.awardXp(120);
      this.emit({ type: "beacon-loot" });
      this.showToast(
        `Claimed Cave Artifact! Island Artifacts: ${String(this.resources.artifact)}/${String(ARTIFACTS_REQUIRED)}`,
        "level",
        4.0,
      );
      this.saveToStorage();
      return;
    }

    if (p.kind === "pickup-spear" && p.targetId) {
      const idx = this.droppedSpears.findIndex((s) => s.id === p.targetId);
      if (idx >= 0) {
        this.droppedSpears.splice(idx, 1);
        this.spearCount += 1;
        this.invalidateDroppedSpears();
        this.invalidateHotbar();
        this.showToast("Retrieved Wooden Spear!", "gain", 1.8);
      }
      return;
    }

    if (p.kind === "summon-guardian") {
      this.summonObeliskGuardian();
      return;
    }

    if (p.kind === "obelisk") {
      const bossActive = this.getActiveBossGuardian() !== null;
      if (bossActive) {
        this.showToast(`Defeat the ${BOSS_NAME} before activating Ascension!`, "warn", 3.4);
      } else if (this.resources.artifact >= ARTIFACTS_REQUIRED && this.bossDefeated) {
        this.triggerAscension();
      } else if (this.resources.artifact >= ARTIFACTS_REQUIRED) {
        this.summonObeliskGuardian();
      } else {
        this.showToast(
          `Obelisk requires ${String(ARTIFACTS_REQUIRED)} Island Artifacts (${String(this.resources.artifact)}/${String(ARTIFACTS_REQUIRED)}). Loot Supply Beacons, the Artifact Cave, or conquer the T-Rex!`,
          "warn",
          3.8,
        );
      }
      return;
    }

    if (p.kind === "supply-beacon" && p.targetId) {
      const beacon = this.beacons.find((b) => b.id === p.targetId && b.landed && !b.looted);
      if (beacon) {
        this.lootSupplyBeacon(beacon);
      }
      return;
    }

    if (p.kind === "tame-dino" && p.targetId) {
      const dino = this.dinos.find((d) => d.id === p.targetId && d.aiState === "unconscious");
      if (dino) {
        this.feedUnconsciousDino(dino, false);
      }
      return;
    }

    if (p.kind === "passive-tame" && p.targetId) {
      const dino = this.dinos.find(
        (d) =>
          d.id === p.targetId &&
          !d.tamed &&
          d.aiState !== "dead" &&
          d.aiState !== "unconscious" &&
          Boolean(DINO_SPECIES_SPECS[d.species].passiveTameable),
      );
      if (dino) {
        this.feedPassiveTameDino(dino);
      }
      return;
    }

    if (p.kind === "mount-dino" && p.targetId) {
      this.openContainer(p.targetId);
      return;
    }

    if (p.kind === "door" && p.targetId) {
      this.toggleDoor(p.targetId);
      return;
    }

    if (p.kind === "campfire" && p.targetId) {
      const campfire = this.structures.find((s) => s.id === p.targetId);
      if (campfire) {
        this.openContainer(campfire.id);
      }
      return;
    }

    if ((p.kind === "storage-box" || p.kind === "station") && p.targetId) {
      this.openContainer(p.targetId);
      return;
    }

    if (p.kind === "harvest-carcass" && p.targetId) {
      const carcass = this.dinos.find(
        (d) => d.id === p.targetId && d.aiState === "dead" && d.carcassRemaining > 0,
      );
      if (carcass) {
        this.harvestCarcass(carcass, this.getActiveTool(), false);
      }
      return;
    }

    if ((p.kind === "forage-bush" || p.kind === "pickup-stone") && p.targetId) {
      const node = this.nodes.find((n) => n.id === p.targetId && !n.depleted);
      if (node) {
        this.harvestNode(node, "fists");
      }
      return;
    }

    if (p.kind === "drink-water") {
      this.water = PLAYER_MAX_WATER;
      if (this.hasWaterskin && this.waterskinCharges !== MAX_WATERSKIN_CHARGES) {
        this.waterskinCharges = MAX_WATERSKIN_CHARGES;
        this.invalidateHotbar();
      }
      this.emit({ type: "drink-water" });
      this.showToast(
        this.hasWaterskin
          ? "Drank fresh water & refilled Waterskin (100%)"
          : "Drank fresh water (Water 100%)",
        "gain",
        2.2,
      );
      return;
    }

    if (p.kind === "demolish-structure") {
      this.demolishNearestStructure(p.targetId);
      return;
    }

    if (p.kind === "drink-waterskin") {
      this.drinkWaterskin();
    }
  }

  private feedPassiveTameDino(dino: MutableDino): void {
    if (dino.feedCooldown > 0) {
      return;
    }
    if (this.resources.sweetberry <= 0) {
      this.showToast("Gather Sweetberries to hand-feed this docile Dodo!", "warn", 2.4);
      return;
    }
    this.resources.sweetberry -= 1;
    this.invalidateResources();
    dino.feedCooldown = 0.8;
    dino.tameProgress = Math.min(
      100,
      dino.tameProgress + DINO_SPECIES_SPECS[dino.species].tamePerFeed,
    );
    this.emit({ type: "dino-passive-feed", species: dino.species });
    if (dino.tameProgress >= 100) {
      this.completeDinoTame(dino);
    } else {
      this.showToast(
        `Hand-fed ${dino.name} Sweetberry (${String(Math.round(dino.tameProgress))}% tamed)!`,
        "tame",
        2.2,
      );
    }
  }

  private handleMountOrSedative(): void {
    this.refreshEnvironmentAndPrompts();
    if (this.prompt.kind === "tame-dino" && this.prompt.targetId) {
      const dino = this.dinos.find(
        (d) => d.id === this.prompt.targetId && d.aiState === "unconscious",
      );
      if (dino) {
        this.feedUnconsciousDino(dino, true);
        return;
      }
    }

    const candidate = this.findNearbyTamedMount(6.8);
    if (candidate) {
      if (!candidate.saddled) {
        const spec = DINO_SPECIES_SPECS[candidate.species];
        const needed = spec.saddleType === "parasaur" ? "Light Saddle" : "Apex Saddle";
        this.showToast(
          `Craft a ${needed} or Dino Saddle in the Codex Menu to ride ${candidate.name}!`,
          "warn",
          3.0,
        );
        return;
      }
      this.mountDino(candidate.id);
    }
  }

  private feedUnconsciousDino(dino: MutableDino, sedativeMode: boolean): void {
    if (dino.feedCooldown > 0) {
      return;
    }
    const spec = DINO_SPECIES_SPECS[dino.species];

    if (sedativeMode) {
      if (this.resources.sedative > 0) {
        this.resources.sedative -= 1;
        this.invalidateResources();
        dino.torpor = Math.min(dino.maxTorpor, dino.torpor + dino.maxTorpor * 0.48);
        dino.feedCooldown = 0.6;
        this.emit({ type: "dino-feed", sedative: true });
        this.showToast(`Fed Sedative to ${dino.name} (Torpor boosted!)`, "info", 2.2);
      } else if (this.resources.drowsyberry > 0) {
        this.resources.drowsyberry -= 1;
        this.invalidateResources();
        dino.torpor = Math.min(dino.maxTorpor, dino.torpor + dino.maxTorpor * 0.2);
        dino.feedCooldown = 0.5;
        this.emit({ type: "dino-feed", sedative: true });
        this.showToast(`Fed Drowsyberry to ${dino.name} (+20% Torpor)`, "info", 2.0);
      } else {
        this.showToast("Need Drowsyberries or Sedative to keep dino asleep!", "warn", 2.2);
      }
      return;
    }

    if (dino.hungerProgress < 1) {
      this.showToast(
        `${dino.name} is digesting... (${String(Math.round(dino.hungerProgress * 100))}% appetite)`,
        "info",
        1.6,
      );
      return;
    }

    let gain: number;
    let tePenalty: number;
    if (spec.diet === "herbivore") {
      if (this.resources.sweetberry <= 0) {
        this.showToast("Gather Sweetberries from bushes to tame herbivores!", "warn", 2.4);
        return;
      }
      this.resources.sweetberry -= 1;
      this.invalidateResources();
      gain = spec.tamePerFeed;
      tePenalty = 1.5;
    } else {
      if (this.resources.rawMeat > 0) {
        this.resources.rawMeat -= 1;
        this.invalidateResources();
        gain = spec.tamePerFeed * 1.2;
        tePenalty = 1.5;
      } else if (this.resources.cookedMeat > 0) {
        this.resources.cookedMeat -= 1;
        this.invalidateResources();
        gain = spec.tamePerFeed * 0.85;
        tePenalty = 8;
      } else {
        this.showToast("Hunt for Raw or Cooked Meat to tame carnivores!", "warn", 2.4);
        return;
      }
    }

    dino.tameEffectiveness = Math.max(
      0,
      Math.round((dino.tameEffectiveness - tePenalty) * 10) / 10,
    );
    dino.hungerProgress = 0;
    dino.feedCooldown = 0.65;
    dino.tameProgress = Math.min(100, dino.tameProgress + gain);
    this.emit({ type: "dino-feed", sedative: false });

    if (dino.tameProgress >= 100) {
      this.completeDinoTame(dino);
    } else {
      this.showToast(
        `Taming ${dino.name}: ${String(Math.round(dino.tameProgress))}% (TE ${String(Math.round(dino.tameEffectiveness))}%)`,
        "tame",
        2.0,
      );
    }
  }

  private completeDinoTame(dino: MutableDino): void {
    const spec = DINO_SPECIES_SPECS[dino.species];
    const bonusLevels = Math.floor(dino.level * 0.5 * (dino.tameEffectiveness / 100));
    if (bonusLevels > 0) {
      dino.level += bonusLevels;
    }
    const updated = computeDinoMaxStats(dino.species, dino.level, dino.statLevels);
    dino.maxHp = updated.maxHp;
    dino.maxStamina = Math.round(updated.maxStamina * (1 + bonusLevels * 0.02));
    dino.maxWeight = updated.maxWeight;
    dino.tamed = true;
    dino.tameProgress = 100;
    dino.torpor = 0;
    dino.bolaTimer = 0;
    dino.hp = dino.maxHp;
    dino.stamina = dino.maxStamina;
    dino.saddled = this.hasSaddleFor(dino.species);
    dino.saddleArmor = dino.saddled ? 25 : 0;
    dino.whistleOrder = this.whistleMode === "stay" ? "stay" : "follow";
    dino.stance = "neutral";
    dino.aiState = dino.whistleOrder;
    dino.metaVersion += 1;
    this.stats.dinosTamed += 1;

    if (dino.species === "trex" && this.resources.artifact < ARTIFACTS_REQUIRED) {
      this.resources.artifact += 1;
      this.invalidateResources();
      this.showToast("Tamed the Apex T-Rex! Claimed an Island Artifact!", "tame", 4.2);
    } else if (bonusLevels > 0) {
      this.showToast(
        `Tamed ${dino.name} (Lv ${String(dino.level)}, +${String(bonusLevels)} bonus)!`,
        "tame",
        3.6,
      );
    } else {
      this.showToast(`Tamed ${dino.name} (Lv ${String(dino.level)})!`, "tame", 3.6);
    }

    this.awardXp(spec.xpOnTame);
    this.emit({ type: "dino-tamed", species: dino.species });
    this.saveToStorage();
  }

  private lootSupplyBeacon(beacon: MutableBeacon): void {
    beacon.looted = true;
    this.invalidateBeacons();
    this.lootedBeaconIds.add(beacon.id);
    this.stats.beaconsLooted += 1;

    if (beacon.tier === "white") {
      this.resources.thatch += 10;
      this.resources.fiber += 10;
      this.resources.sweetberry += 6;
      this.resources.sedative += 2;
      this.resources.cookedMeat += 2;
    } else if (beacon.tier === "green") {
      this.resources.sedative += 3;
      this.resources.flint += 8;
      this.resources.hide += 8;
      this.resources.cookedMeat += 3;
    } else if (beacon.tier === "blue") {
      this.resources.sedative += 5;
      this.resources.hide += 12;
      this.resources.wood += 12;
      this.resources.metalIngot += 2;
      this.tranqArrowCount += 6;
    } else {
      this.resources.sedative += 6;
      this.resources.cookedMeat += 6;
      this.resources.metalIngot += 4;
      this.tranqArrowCount += 10;
    }

    if (this.resources.artifact < ARTIFACTS_REQUIRED) {
      this.resources.artifact += 1;
      this.pushHarvestFeed("artifact", 1);
    }

    this.invalidateResources();
    this.awardXp(70);
    this.emit({ type: "beacon-loot" });
    this.showToast(
      `Supply Beacon looted! Island Artifacts: ${String(this.resources.artifact)}/${String(ARTIFACTS_REQUIRED)}`,
      "gain",
      3.8,
    );
    this.saveToStorage();
  }

  private performMountPrimaryAttack(): void {
    const mount = this.dinos.find((d) => d.id === this.mountedDinoId && d.aiState !== "dead");
    if (!mount || mount.attackCooldown > 0) {
      return;
    }
    const spec = DINO_SPECIES_SPECS[mount.species];
    const mountDmg = this.getDinoAttackDamage(mount);
    mount.yaw = this.playerYaw;
    mount.attackCooldown = spec.attackCooldown * 0.85;
    mount.attackTimer = 0.45;
    this.emit({ type: "dino-roar", species: mount.species, intense: false });

    const reach = spec.attackRange + 2.2;
    const fx = Math.sin(mount.yaw);
    const fz = Math.cos(mount.yaw);

    // 1. Damage wild dinos in front cone
    let hitLiveTarget = false;
    for (const target of this.dinos) {
      if (target.id === mount.id || target.tamed || target.aiState === "dead") {
        continue;
      }
      const dx = target.x - mount.x;
      const dz = target.z - mount.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= reach + DINO_SPECIES_SPECS[target.species].radius) {
        const dot = dist > 0.01 ? (dx * fx + dz * fz) / dist : 1;
        if (dot >= 0.25) {
          const postState = this.damageDino(target, mountDmg, 10, true, mount.x, mount.z, mount);
          if (postState !== "dead") {
            if (mount.species === "stego" && mount.plateMode === "heavy") {
              target.slowTimer = Math.max(target.slowTimer, 4.0);
            } else if (mount.species === "carno") {
              target.bleedTimer = Math.max(target.bleedTimer, 5.0);
            }
          }
          hitLiveTarget = true;
        }
      }
    }

    // 2. Carnivore mounts harvest nearby dead carcasses
    if (spec.diet === "carnivore" && !hitLiveTarget) {
      for (const target of this.dinos) {
        if (target.aiState !== "dead" || target.carcassRemaining <= 0) {
          continue;
        }
        const dx = target.x - mount.x;
        const dz = target.z - mount.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= reach + DINO_SPECIES_SPECS[target.species].radius) {
          this.harvestCarcass(target, "fists", true);
          this.awardDinoXp(mount, 6);
          return;
        }
      }
    }

    // 3. Role-based mounted node harvesting
    let bestNode: MutableNode | null = null;
    let bestNodeDist = reach;
    for (const node of this.nodes) {
      if (node.depleted) {
        continue;
      }
      const dx = node.x - mount.x;
      const dz = node.z - mount.z;
      const dist = Math.hypot(dx, dz);
      const nodeRadius = getResourceColliderRadius(node.kind, node.x, node.z, node.scale);
      const surfaceDist = Math.max(0, dist - nodeRadius);
      if (surfaceDist <= bestNodeDist) {
        const dot = dist > 0.05 ? (dx * fx + dz * fz) / dist : 1;
        if (dot >= 0.05) {
          bestNodeDist = surfaceDist;
          bestNode = node;
        }
      }
    }
    if (bestNode) {
      this.harvestNodeForMount(bestNode, mount);
    }
  }

  private performMountSpecial(): void {
    const mount = this.dinos.find((d) => d.id === this.mountedDinoId && d.aiState !== "dead");
    if (!mount) {
      return;
    }
    if (mount.species === "stego") {
      if (mount.specialCooldown > 0) {
        return;
      }
      mount.specialCooldown = 0.6;
      this.cycleStegoPlateMode();
      return;
    }
    if (mount.specialCooldown > 0) {
      return;
    }
    const spec = DINO_SPECIES_SPECS[mount.species];
    if (!spec.specialLabel || mount.stamina < 20) {
      return;
    }
    mount.stamina = Math.max(0, mount.stamina - 22);
    mount.specialCooldown = 3.5;
    mount.roarPulse = 1;
    mount.attackTimer = 0.6;
    this.emit({ type: "dino-roar", species: mount.species, intense: true });

    if (mount.species === "parasaur") {
      let nearestDist = Infinity;
      let nearestName = "";
      for (const d of this.dinos) {
        if (
          !d.tamed &&
          d.aiState !== "dead" &&
          DINO_SPECIES_SPECS[d.species].temperament === "aggressive"
        ) {
          const dist = Math.hypot(d.x - mount.x, d.z - mount.z);
          if (dist < nearestDist) {
            nearestDist = dist;
            nearestName = d.name;
          }
        }
      }
      this.showToast(
        nearestDist < Infinity
          ? `Parasaur Ping: ${nearestName} detected ${String(Math.round(nearestDist))}m away!`
          : "Parasaur Ping: Area clear of predators!",
        "info",
        3.2,
      );
    } else if (mount.species === "trike") {
      mount.chargeTimer = 1.1;
      this.showToast("Triceratops Horned Charge!", "info", 2.0);
    } else if (mount.species === "raptor") {
      mount.vy = 10.5;
      mount.chargeTimer = 0.65;
      this.showToast("Raptor Leap Pounce!", "info", 2.0);
    } else if (mount.species === "pteranodon") {
      mount.flying = true;
      mount.chargeTimer = 0.65;
      this.showToast("Pteranodon Barrel Roll!", "tame", 2.0);
    } else if (mount.species === "anky") {
      for (const node of this.nodes) {
        if (
          !node.depleted &&
          (node.kind === "metal-node" || node.kind === "boulder") &&
          Math.hypot(node.x - mount.x, node.z - mount.z) <= spec.attackRange + 2.5
        ) {
          this.harvestNodeForMount(node, mount);
        }
      }
      this.showToast("Ankylosaurus Metal Tail Sweep!", "gain", 2.0);
    } else if (mount.species === "carno") {
      mount.chargeTimer = 0.85;
      this.showToast("Carnotaurus Gore Headbutt (Bleed + Knockback)!", "warn", 2.2);
    } else if (mount.species === "megalodon") {
      mount.chargeTimer = 0.7;
      this.showToast("Megalodon Ocean Bite Lunge!", "warn", 2.0);
    } else if (mount.species === "trex") {
      let scared = 0;
      for (const target of this.dinos) {
        if (target.id === mount.id || target.tamed || target.aiState === "dead") {
          continue;
        }
        const dist = Math.hypot(target.x - mount.x, target.z - mount.z);
        if (dist <= 22) {
          const postHitState = this.damageDino(target, 22, 16, true, mount.x, mount.z, mount);
          if (
            postHitState !== "unconscious" &&
            postHitState !== "dead" &&
            target.species !== "trex"
          ) {
            target.aiState = "flee";
            target.aggroTimer = 6;
          }
          scared += 1;
        }
      }
      this.showToast(
        scared > 0
          ? `T-Rex Apex Roar shook ${String(scared)} wild dino${scared > 1 ? "s" : ""}!`
          : "T-Rex Apex Roar echoes across Primeval Isle!",
        "tame",
        2.6,
      );
    }
  }

  // ============================================================================
  // World Simulation (Nodes, Beacons, Projectiles, Dinosaur AI)
  // ============================================================================

  private stepNodes(dt: number): void {
    let changed = false;
    for (const node of this.nodes) {
      if (node.hitShake > 0) {
        node.hitShake = Math.max(0, node.hitShake - dt * 3.8);
        changed = true;
      }
      if (node.depleted) {
        node.respawnTimer -= dt;
        if (node.respawnTimer <= 0) {
          node.depleted = false;
          node.hp = node.maxHp;
          node.respawnTimer = 0;
          changed = true;
        }
      }
    }
    if (changed) {
      this.cachedNodeSnapshots = null;
    }
  }

  private stepBeacons(dt: number): void {
    let changed = false;
    this.beaconSpawnTimer -= dt;
    let activeCount = 0;
    for (const b of this.beacons) {
      if (!b.looted) {
        activeCount += 1;
      }
    }
    if (this.beaconSpawnTimer <= 0 && activeCount < 1) {
      const unlootedPad = SUPPLY_BEACON_PADS.find((pad) => !this.lootedBeaconIds.has(pad.id));
      let pad = unlootedPad;
      let tier: BeaconTier | null = unlootedPad ? unlootedPad.tier : null;

      if (!pad && (this.sandboxContinued || this.resources.artifact < ARTIFACTS_REQUIRED)) {
        pad = SUPPLY_BEACON_PADS[this.beaconCycleIndex % SUPPLY_BEACON_PADS.length];
        tier = BEACON_TIER_ROTATION[this.beaconCycleIndex % BEACON_TIER_ROTATION.length] ?? "white";
        this.beaconCycleIndex += 1;
      }

      if (pad && tier) {
        const groundY = sampleTerrainHeight(pad.x, pad.z);
        const existingIdx = this.beacons.findIndex((b) => b.id === pad.id);
        const beacon: MutableBeacon = {
          id: pad.id,
          tier,
          x: pad.x,
          z: pad.z,
          groundY,
          currentY: groundY + BEACON_START_OFFSET_Y,
          landed: false,
          looted: false,
        };
        if (existingIdx >= 0) {
          this.beacons[existingIdx] = beacon;
        } else {
          this.beacons.push(beacon);
        }
        changed = true;
        this.emit({ type: "beacon-descend", tier });
        this.showToast(`A ${tier.toUpperCase()} Supply Beacon is descending!`, "info", 3.4);
      }
      this.beaconSpawnTimer = 42;
    }

    for (const beacon of this.beacons) {
      if (beacon.looted || beacon.landed) {
        continue;
      }
      beacon.currentY = Math.max(beacon.groundY, beacon.currentY - BEACON_DESCENT_SPEED * dt);
      if (beacon.currentY <= beacon.groundY + 0.01) {
        beacon.currentY = beacon.groundY;
        beacon.landed = true;
      }
      changed = true;
    }

    if (changed) {
      this.invalidateBeacons();
    }
  }

  private stepProjectiles(dt: number): void {
    if (this.projectiles.length === 0) {
      return;
    }
    this.invalidateProjectiles();
    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const proj = this.projectiles[i];
      if (!proj) {
        continue;
      }
      proj.age += dt;
      const prevX = proj.x;
      const prevY = proj.y;
      const prevZ = proj.z;
      const gravity = proj.kind === "venom" ? 8.5 : proj.kind === "bola" ? 11 : 14;
      proj.vy -= gravity * dt;
      proj.x += proj.vx * dt;
      proj.y += proj.vy * dt;
      proj.z += proj.vz * dt;

      let remove = proj.age >= 3.2;
      let hitTerrain = false;
      let hitEntity = false;

      if (!remove && proj.fromPlayer) {
        const segX = proj.x - prevX;
        const segZ = proj.z - prevZ;
        const segLenSq = segX * segX + segZ * segZ;
        let hitTarget: MutableDino | null = null;
        let bestT = Infinity;
        let hitX = proj.x;
        let hitZ = proj.z;
        for (const dino of this.dinos) {
          if (dino.tamed || dino.aiState === "dead") {
            continue;
          }
          const spec = DINO_SPECIES_SPECS[dino.species];
          const t =
            segLenSq > 1e-8
              ? clamp(((dino.x - prevX) * segX + (dino.z - prevZ) * segZ) / segLenSq, 0, 1, 1)
              : 1;
          const closestX = prevX + segX * t;
          const closestY = prevY + (proj.y - prevY) * t;
          const closestZ = prevZ + segZ * t;
          const horiz = Math.hypot(closestX - dino.x, closestZ - dino.z);
          const vert = Math.abs(closestY - (dino.y + spec.height * 0.55));
          if (horiz <= spec.radius + 0.65 && vert <= spec.height * 0.75 + 0.5 && t < bestT) {
            bestT = t;
            hitTarget = dino;
            hitX = closestX;
            hitZ = closestZ;
          }
        }
        if (hitTarget) {
          if (proj.kind === "bola") {
            this.applyBolaHit(hitTarget);
          } else {
            this.damageDino(
              hitTarget,
              proj.damage,
              proj.torporDamage,
              true,
              hitX - proj.vx * 0.05,
              hitZ - proj.vz * 0.05,
            );
            if (proj.kind === "spear") {
              this.pushDroppedSpear({
                id: `spear-${String(this.nextEntityId++)}`,
                x: hitTarget.x,
                y: sampleTerrainHeight(hitTarget.x, hitTarget.z),
                z: hitTarget.z,
                yaw: Math.atan2(proj.vx, proj.vz),
                pitch: -0.35,
              });
            }
          }
          remove = true;
          hitEntity = true;
        }
      } else if (!remove && !proj.fromPlayer) {
        const horiz = Math.hypot(proj.x - this.playerX, proj.z - this.playerZ);
        if (horiz <= 1.25 && Math.abs(proj.y - (this.playerY + 1.0)) <= 1.5) {
          this.venomTimer = Math.max(this.venomTimer, 4.5);
          this.applyPlayerDamage(proj.damage, true, true, true);
          remove = true;
          hitEntity = true;
        }
      }

      if (!hitEntity) {
        const groundY = sampleTerrainHeight(proj.x, proj.z);
        if (proj.y <= groundY) {
          remove = true;
          hitTerrain = true;
        }
      }

      if (hitTerrain && proj.kind === "spear" && proj.fromPlayer) {
        const clamped = computeIslandBoundaryPush(proj.x, proj.z);
        this.pushDroppedSpear({
          id: `spear-${String(this.nextEntityId++)}`,
          x: clamped.x,
          y: sampleTerrainHeight(clamped.x, clamped.z),
          z: clamped.z,
          yaw: Math.atan2(proj.vx, proj.vz),
          pitch: -0.55,
        });
      }

      if (remove) {
        this.projectiles.splice(i, 1);
      }
    }
  }

  private applyBolaHit(dino: MutableDino): void {
    if (dino.isBoss || !BOLA_ELIGIBLE_SPECIES.has(dino.species)) {
      this.showToast(`${dino.name} is too large to be snared by a Bola!`, "warn", 2.2);
      return;
    }
    if (dino.aiState === "unconscious") {
      return;
    }
    if (dino.bolaImmunityTimer > 0) {
      this.showToast(`${dino.name} is temporarily immune to Bolas.`, "info", 2.0);
      return;
    }
    dino.bolaTimer = BOLA_SNARE_SECONDS;
    dino.bolaImmunityTimer = BOLA_IMMUNITY_SECONDS;
    dino.speed = 0;
    dino.flying = false;
    this.emit({ type: "bola-trap", species: dino.species });
    this.showToast(`Snared ${dino.name} with Bola (${String(BOLA_SNARE_SECONDS)}s)!`, "tame", 2.6);
  }

  private alertNearbyKin(struck: MutableDino): void {
    if (struck.species === "trike" || struck.species === "stego" || struck.species === "anky") {
      for (const other of this.dinos) {
        if (
          other.id !== struck.id &&
          !other.tamed &&
          other.species === struck.species &&
          other.aiState !== "dead" &&
          other.aiState !== "unconscious" &&
          Math.hypot(other.x - struck.x, other.z - struck.z) <= 18
        ) {
          other.aiState = "chase";
          other.aggroTimer = 14;
        }
      }
    } else if (struck.species === "raptor" || struck.species === "dilophosaur") {
      for (const other of this.dinos) {
        if (
          other.id !== struck.id &&
          !other.tamed &&
          other.species === struck.species &&
          other.aiState !== "dead" &&
          other.aiState !== "unconscious" &&
          Math.hypot(other.x - struck.x, other.z - struck.z) <= 16
        ) {
          other.aiState = "chase";
          other.aggroTimer = 14;
        }
      }
    }
  }

  private handleDinoDeath(
    dino: MutableDino,
    fromPlayer: boolean,
    attackerDino?: MutableDino,
  ): void {
    const spec = DINO_SPECIES_SPECS[dino.species];
    dino.aiState = "dead";
    dino.speed = 0;
    dino.bolaTimer = 0;
    dino.bleedTimer = 0;
    dino.bleedTickTimer = 0;
    dino.flying = false;
    if (this.mountedDinoId === dino.id) {
      this.dismountDino();
    }
    if (this.activeContainerId === dino.id) {
      this.closeContainer();
    }
    if (this.whistleTargetDinoId === dino.id) {
      this.whistleTargetDinoId = null;
    }
    if (dino.tamed) {
      dino.carcassRemaining = 0;
      dino.carcassDecayTimer = 0;
      this.emit({
        type: "dino-died",
        species: dino.species,
        tamed: true,
        name: dino.name,
      });
      this.showToast(`Your tamed ${dino.name} (Lv ${String(dino.level)}) was killed!`, "warn", 4.5);
    } else {
      dino.carcassRemaining = 1.0;
      dino.carcassDecayTimer = CARCASS_DECAY_SECONDS;
      dino.respawnTimer = 90;
      this.emit({
        type: "dino-died",
        species: dino.species,
        tamed: false,
        name: dino.name,
      });
      if (attackerDino && attackerDino.tamed) {
        this.awardDinoXp(attackerDino, spec.xpOnKill);
      }
      if (dino.isBoss) {
        this.bossDefeated = true;
        this.bossGuardianId = null;
        this.stats.dinosDefeated += 1;
        this.awardXp(400);
        this.emit({ type: "boss-defeated", name: dino.name });
        this.showToast(
          `${dino.name} defeated! Return to the Alien Obelisk to Ascend!`,
          "level",
          4.8,
        );
        this.saveToStorage();
      } else if (fromPlayer) {
        this.stats.dinosDefeated += 1;
        this.awardXp(spec.xpOnKill);
        if (dino.species === "trex" && this.resources.artifact < ARTIFACTS_REQUIRED) {
          this.resources.artifact += 1;
          this.invalidateResources();
          this.pushHarvestFeed("artifact", 1);
          this.showToast(
            "Defeated Apex T-Rex! +1 Artifact! Harvest carcass with Pick (Meat) or Hatchet (Hide).",
            "gain",
            4.0,
          );
        } else {
          this.showToast(
            `Defeated ${dino.name}! Swing Pick (Meat) or Hatchet (Hide) to harvest carcass.`,
            "gain",
            2.8,
          );
        }
      }
    }
  }

  private applyBleedDamageToDino(dino: MutableDino, damageAmount: number): void {
    if (dino.aiState === "dead" || damageAmount <= 0) {
      return;
    }
    dino.hp = Math.max(0, dino.hp - damageAmount);
    if (dino.hp <= 0) {
      this.handleDinoDeath(dino, !dino.tamed);
    }
  }

  private damageDino(
    dino: MutableDino,
    damage: number,
    torporDamage: number,
    fromPlayer: boolean,
    attackerX?: number,
    attackerZ?: number,
    attackerDino?: MutableDino,
  ): DinoAiState {
    if (dino.aiState === "dead") {
      return dino.aiState;
    }
    const spec = DINO_SPECIES_SPECS[dino.species];

    let effectiveDamage = damage;
    let effectiveTorpor = torporDamage;
    const armorPiercing =
      attackerDino?.species === "stego" && attackerDino.plateMode === "sharpened";

    // Triceratops frontal frill armor (0.35x) unless armor-pierced
    if (
      !armorPiercing &&
      dino.species === "trike" &&
      dino.aiState !== "unconscious" &&
      attackerX !== undefined &&
      attackerZ !== undefined
    ) {
      const atkDx = dino.x - attackerX;
      const atkDz = dino.z - attackerZ;
      const atkDist = Math.hypot(atkDx, atkDz);
      if (atkDist > 0.05) {
        const fx = Math.sin(dino.yaw);
        const fz = Math.cos(dino.yaw);
        const dot = (atkDx * fx + atkDz * fz) / atkDist;
        if (dot < -0.35) {
          effectiveDamage *= 0.35;
          effectiveTorpor *= 0.5;
        }
      }
    }

    // Stego Hardened Plate Mode DR (0.65x incoming damage)
    if (dino.species === "stego" && dino.plateMode === "hardened" && !armorPiercing) {
      effectiveDamage *= 0.65;
    }

    // Tamed Per-Dino Saddle Armor DR (+25 armor -> 0.65x incoming damage!)
    if (dino.tamed && dino.saddleArmor > 0 && !armorPiercing) {
      effectiveDamage *= computeSaddleDamageMultiplier(dino.saddleArmor);
    }

    if (!dino.tamed && dino.aiState === "unconscious" && effectiveDamage > 0) {
      dino.tameEffectiveness = Math.max(0, Math.round((dino.tameEffectiveness - 28) * 10) / 10);
    }

    dino.hp = Math.max(0, dino.hp - effectiveDamage);
    const roundedDmg = Math.round(effectiveDamage);
    const roundedTorpor = Math.round(effectiveTorpor);

    if (dino.hp <= 0) {
      this.handleDinoDeath(dino, fromPlayer, attackerDino);
      this.emit({
        type: "dino-hit",
        species: dino.species,
        torporHit: false,
        amount: roundedDmg,
        torporAmount: 0,
        worldX: dino.x,
        worldY: dino.y + spec.height * 0.7,
        worldZ: dino.z,
      });
      return dino.aiState;
    }

    if (!dino.tamed && !dino.isBoss && effectiveTorpor > 0 && dino.aiState !== "unconscious") {
      dino.torpor = Math.min(dino.maxTorpor, dino.torpor + effectiveTorpor);
      if (dino.torpor >= dino.maxTorpor) {
        dino.aiState = "unconscious";
        dino.speed = 0;
        dino.attackTimer = 0;
        dino.bolaTimer = 0;
        dino.flying = false;
        dino.y = spec.aquatic
          ? Math.max(sampleTerrainHeight(dino.x, dino.z) + 0.45, Math.min(WATER_Y - 0.9, dino.y))
          : sampleTerrainHeight(dino.x, dino.z);
        dino.tameEffectiveness = 100;
        dino.hungerProgress = 1;
        this.emit({ type: "dino-ko", species: dino.species });
        this.showToast(
          `${dino.name} knocked unconscious! Feed ${spec.diet === "herbivore" ? "Sweetberries" : "Raw Meat"} to tame!`,
          "tame",
          3.8,
        );
        return dino.aiState;
      }
    }

    this.emit({
      type: "dino-hit",
      species: dino.species,
      torporHit: effectiveTorpor >= 25,
      amount: roundedDmg,
      torporAmount: roundedTorpor,
      worldX: dino.x,
      worldY: dino.y + spec.height * 0.7,
      worldZ: dino.z,
    });

    if (!dino.tamed && dino.aiState !== "unconscious") {
      if (spec.temperament === "docile" || spec.temperament === "skittish") {
        dino.aiState = "flee";
        dino.aggroTimer = 6.5;
      } else if (fromPlayer) {
        dino.aiState = "chase";
        dino.aggroTimer = 14;
      }
      if (fromPlayer) {
        this.alertNearbyKin(dino);
      }
    }
    return dino.aiState;
  }

  private stepDinos(dt: number): void {
    for (const dino of this.dinos) {
      const spec = DINO_SPECIES_SPECS[dino.species];
      dino.attackTimer = Math.max(0, dino.attackTimer - dt);
      dino.attackCooldown = Math.max(0, dino.attackCooldown - dt);
      dino.specialCooldown = Math.max(0, dino.specialCooldown - dt);
      dino.roarPulse = Math.max(0, dino.roarPulse - dt * 1.4);
      dino.feedCooldown = Math.max(0, dino.feedCooldown - dt);
      dino.bolaTimer = Math.max(0, dino.bolaTimer - dt);
      dino.bolaImmunityTimer = Math.max(0, dino.bolaImmunityTimer - dt);
      dino.slowTimer = Math.max(0, dino.slowTimer - dt);

      // Carno bleed tick on living dinos (discrete 0.5s ticks, 2.5% maxHp/s without TE% penalty or hit spam)
      if (dino.aiState !== "dead" && dino.bleedTimer > 0) {
        const appliedDt = Math.min(dt, dino.bleedTimer);
        dino.bleedTimer = Math.max(0, dino.bleedTimer - dt);
        dino.bleedTickTimer += appliedDt;
        const tickCount = Math.floor((dino.bleedTickTimer + 1e-9) / BLEED_TICK_INTERVAL);
        let damageAmount = 0;
        if (tickCount > 0) {
          dino.bleedTickTimer = Math.max(0, dino.bleedTickTimer - tickCount * BLEED_TICK_INTERVAL);
          damageAmount += dino.maxHp * 0.025 * (tickCount * BLEED_TICK_INTERVAL);
        }
        if (dino.bleedTimer <= 0 && dino.bleedTickTimer > 1e-6) {
          damageAmount += dino.maxHp * 0.025 * dino.bleedTickTimer;
          dino.bleedTickTimer = 0;
        }
        if (damageAmount > 0) {
          this.applyBleedDamageToDino(dino, damageAmount);
          if (dino.hp <= 0) {
            continue;
          }
        }
      } else if (dino.bleedTickTimer > 0) {
        dino.bleedTickTimer = 0;
      }

      if (dino.aiState === "dead") {
        if (!dino.tamed) {
          if (dino.carcassRemaining > 0) {
            dino.carcassDecayTimer -= dt;
            if (dino.carcassDecayTimer <= 0) {
              dino.carcassRemaining = 0;
              dino.carcassDecayTimer = 0;
              dino.respawnTimer = 90;
            }
          } else if (!dino.isBoss) {
            dino.respawnTimer -= dt;
            if (dino.respawnTimer <= 0) {
              dino.x = dino.homeX;
              dino.z = dino.homeZ;
              const groundY = sampleTerrainHeight(dino.x, dino.z);
              dino.y = spec.aquatic
                ? Math.max(groundY + 0.5, Math.min(WATER_Y - 1.1, WATER_Y - 1.5))
                : groundY;
              dino.hp = dino.maxHp;
              dino.torpor = 0;
              dino.tameProgress = 0;
              dino.tameEffectiveness = 100;
              dino.hungerProgress = 1;
              dino.bolaTimer = 0;
              dino.bolaImmunityTimer = 0;
              dino.bleedTimer = 0;
              dino.bleedTickTimer = 0;
              dino.slowTimer = 0;
              dino.flying = false;
              dino.aiState = "idle";
            }
          }
        }
        continue;
      }

      if (dino.id === this.mountedDinoId) {
        dino.aiState = "mounted";
        continue;
      }

      if (dino.aiState === "unconscious") {
        dino.speed = 0;
        dino.hungerProgress = Math.min(1, dino.hungerProgress + dt / TAME_HUNGER_REFILL_SECONDS);
        dino.torpor = Math.max(0, dino.torpor - spec.torporDecayPerSec * dt);
        if (dino.torpor <= 0) {
          dino.aiState = "wander";
          dino.tameProgress = Math.max(0, dino.tameProgress * 0.5);
          dino.tameEffectiveness = 100;
          dino.hungerProgress = 1;
          this.showToast(`${dino.name} woke up!`, "warn", 2.5);
        }
        continue;
      }

      if (dino.tamed) {
        this.stepTamedDinoAi(dino, dt);
      } else {
        this.stepWildDinoAi(dino, dt);
      }
    }

    this.resolveTamedDinoSeparation();
  }

  private getTameFormationSlot(
    dino: MutableDino,
    order: "follow" | "move-to",
  ): { readonly slotIndex: number; readonly slotCount: number } {
    const isAquatic = Boolean(DINO_SPECIES_SPECS[dino.species].aquatic);
    const moveTarget = order === "move-to" ? this.whistleMoveTarget : null;
    let slotIndex = 0;
    let slotCount = 0;
    for (let i = 0; i < this.dinos.length; i += 1) {
      const d = this.dinos[i];
      if (
        !d ||
        !d.tamed ||
        d.aiState === "dead" ||
        d.id === this.mountedDinoId ||
        Boolean(DINO_SPECIES_SPECS[d.species].aquatic) !== isAquatic
      ) {
        continue;
      }
      const inOrder =
        d.whistleOrder === order ||
        (order === "move-to" &&
          moveTarget !== null &&
          d.whistleOrder === "stay" &&
          Math.hypot(d.x - moveTarget.x, d.z - moveTarget.z) <= 18);
      if (!inOrder) {
        continue;
      }
      if (d.id === dino.id) {
        slotIndex = slotCount;
      }
      slotCount += 1;
    }
    this.scratchFormationSlot.slotIndex = slotIndex;
    this.scratchFormationSlot.slotCount = slotCount;
    return this.scratchFormationSlot;
  }

  private getTamedMinSeparation(radiusA: number, radiusB: number): number {
    return Math.max(1.85, (radiusA + radiusB) * 1.28);
  }

  private wouldStepOverlapTame(
    dino: MutableDino,
    targetX: number,
    targetZ: number,
    maxStep: number,
  ): boolean {
    const dx = targetX - dino.x;
    const dz = targetZ - dino.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= 1e-4) {
      return false;
    }
    const step = Math.min(dist, maxStep);
    const cx = dino.x + (dx / dist) * step;
    const cz = dino.z + (dz / dist) * step;
    const spec = DINO_SPECIES_SPECS[dino.species];
    const isAquatic = Boolean(spec.aquatic);

    for (let i = 0; i < this.dinos.length; i += 1) {
      const other = this.dinos[i];
      if (!other || other === dino || !other.tamed || other.aiState === "dead") {
        continue;
      }
      if (other.id !== this.mountedDinoId && other.speed > 0.05) {
        continue;
      }
      const otherSpec = DINO_SPECIES_SPECS[other.species];
      if (isAquatic !== Boolean(otherSpec.aquatic)) {
        continue;
      }
      if (Math.abs(other.y - dino.y) > 2.6) {
        continue;
      }
      const minDist = this.getTamedMinSeparation(spec.radius, otherSpec.radius);
      const curDx = other.x - dino.x;
      const curDz = other.z - dino.z;
      const curDistSq = curDx * curDx + curDz * curDz;
      const nextDx = other.x - cx;
      const nextDz = other.z - cz;
      const nextDistSq = nextDx * nextDx + nextDz * nextDz;
      if (nextDistSq < minDist * minDist && nextDistSq < curDistSq - 1e-4) {
        return true;
      }
    }
    return false;
  }

  private applySeparatedDinoPosition(dino: MutableDino, targetX: number, targetZ: number): void {
    const spec = DINO_SPECIES_SPECS[dino.species];
    const pos = this.scratchSepPos;
    pos.x = targetX;
    pos.z = targetZ;

    if (spec.aquatic) {
      if (!Number.isFinite(pos.x) || !Number.isFinite(pos.z)) {
        return;
      }
      const radial = Math.hypot(pos.x, pos.z);
      if (radial > ISLAND_BOUNDARY_RADIUS && radial > 0) {
        const scale = ISLAND_BOUNDARY_RADIUS / radial;
        pos.x *= scale;
        pos.z *= scale;
      }
      const nextGroundY = sampleTerrainHeight(pos.x, pos.z);
      if (nextGroundY <= WATER_Y - 0.85) {
        dino.x = pos.x;
        dino.z = pos.z;
        dino.y = Math.max(nextGroundY + 0.5, Math.min(WATER_Y - 0.85, dino.y));
      } else {
        const outLen = Math.max(0.05, Math.hypot(dino.x, dino.z));
        const pushStep = Math.hypot(pos.x - dino.x, pos.z - dino.z);
        pos.x = dino.x + (dino.x / outLen) * pushStep;
        pos.z = dino.z + (dino.z / outLen) * pushStep;
        const outRadial = Math.hypot(pos.x, pos.z);
        if (outRadial > ISLAND_BOUNDARY_RADIUS && outRadial > 0) {
          const scale = ISLAND_BOUNDARY_RADIUS / outRadial;
          pos.x *= scale;
          pos.z *= scale;
        }
        const outGroundY = sampleTerrainHeight(pos.x, pos.z);
        if (outGroundY <= WATER_Y - 0.85) {
          dino.x = pos.x;
          dino.z = pos.z;
          dino.y = Math.max(outGroundY + 0.5, Math.min(WATER_Y - 0.85, dino.y));
        }
      }
      return;
    }

    const colliderRadius = Math.min(1.4, spec.radius * 0.72);
    this.resolveObstacleCollisionsInPlace(pos, colliderRadius);
    dino.x = pos.x;
    dino.z = pos.z;
    const baseTerrainY = Math.max(sampleTerrainHeight(dino.x, dino.z), WATER_Y - spec.height * 0.4);
    if (dino.flying) {
      const minFlyY = Math.max(baseTerrainY, WATER_Y + 0.1);
      if (dino.y < minFlyY) {
        dino.y = minFlyY;
      }
    } else {
      dino.y = baseTerrainY;
    }
  }

  private resolveTamedDinoSeparation(iterations = 4): void {
    const count = this.dinos.length;
    if (count < 2) {
      return;
    }
    for (let iter = 0; iter < iterations; iter += 1) {
      let movedAny = false;
      for (let i = 0; i < count; i += 1) {
        const a = this.dinos[i];
        if (!a || !a.tamed || a.aiState === "dead") {
          continue;
        }
        const specA = DINO_SPECIES_SPECS[a.species];
        const aquaticA = Boolean(specA.aquatic);
        for (let j = i + 1; j < count; j += 1) {
          const b = this.dinos[j];
          if (!b || !b.tamed || b.aiState === "dead") {
            continue;
          }
          const specB = DINO_SPECIES_SPECS[b.species];
          if (aquaticA !== Boolean(specB.aquatic)) {
            continue;
          }
          if (Math.abs(a.y - b.y) > 2.6) {
            continue;
          }
          const minDist = this.getTamedMinSeparation(specA.radius, specB.radius);
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const distSq = dx * dx + dz * dz;
          if (distSq >= minDist * minDist) {
            continue;
          }

          const dist = Math.sqrt(distSq);
          let nx: number;
          let nz: number;
          if (dist > 1e-4) {
            nx = dx / dist;
            nz = dz / dist;
          } else {
            const fallbackAngle = (i + 1) * 1.6180339 + (j + 1) * 2.3999632;
            nx = Math.cos(fallbackAngle);
            nz = Math.sin(fallbackAngle);
          }

          const aMounted = a.id === this.mountedDinoId;
          const bMounted = b.id === this.mountedDinoId;
          let wA: number;
          let wB: number;
          if (aMounted && !bMounted) {
            wA = 0;
            wB = 1;
          } else if (bMounted && !aMounted) {
            wA = 1;
            wB = 0;
          } else if (aMounted && bMounted) {
            continue;
          } else {
            const aStay = a.whistleOrder === "stay";
            const bStay = b.whistleOrder === "stay";
            if (aStay && !bStay) {
              wA = 0.25;
              wB = 0.75;
            } else if (bStay && !aStay) {
              wA = 0.75;
              wB = 0.25;
            } else {
              wA = 0.5;
              wB = 0.5;
            }
          }

          const overlap = minDist - dist;
          if (wA > 0) {
            this.applySeparatedDinoPosition(a, a.x - nx * overlap * wA, a.z - nz * overlap * wA);
          }
          if (wB > 0) {
            this.applySeparatedDinoPosition(b, b.x + nx * overlap * wB, b.z + nz * overlap * wB);
          }
          movedAny = true;
        }
      }
      if (!movedAny) {
        break;
      }
    }
  }

  private stepTamedDinoAi(dino: MutableDino, dt: number): void {
    const spec = DINO_SPECIES_SPECS[dino.species];
    dino.hp = Math.min(dino.maxHp, dino.hp + 1.5 * dt);
    dino.stamina = Math.min(dino.maxStamina, dino.stamina + 18 * dt);

    // 1. Tactical Whistle: Attack Target
    if (dino.whistleOrder === "attack-target") {
      const target =
        this.whistleTargetDinoId !== null
          ? this.dinos.find(
              (d) =>
                d.id === this.whistleTargetDinoId &&
                !d.tamed &&
                d.aiState !== "dead" &&
                d.aiState !== "unconscious",
            )
          : undefined;
      if (target) {
        const dist = Math.hypot(target.x - dino.x, target.z - dino.z);
        if (dist <= spec.attackRange + DINO_SPECIES_SPECS[target.species].radius + 0.7) {
          dino.aiState = "attack";
          dino.speed = 0;
          dino.yaw = lerpAngle(dino.yaw, Math.atan2(target.x - dino.x, target.z - dino.z), 8 * dt);
          if (dino.attackCooldown <= 0) {
            dino.attackCooldown = spec.attackCooldown;
            dino.attackTimer = 0.4;
            this.damageDino(target, this.getDinoAttackDamage(dino), 0, true, dino.x, dino.z, dino);
          }
        } else {
          dino.aiState = "chase";
          this.moveDinoToward(dino, target.x, target.z, spec.runSpeed * 0.95, dt);
        }
        return;
      }
      const restoreOrder = dino.preAttackOrder;
      dino.whistleOrder = restoreOrder;
      dino.aiState = restoreOrder;
    }

    // 2. Tactical Whistle: Move To
    if (dino.whistleOrder === "move-to" && this.whistleMoveTarget) {
      const slot = this.getTameFormationSlot(dino, "move-to");
      let moveTargetX = this.whistleMoveTarget.x;
      let moveTargetZ = this.whistleMoveTarget.z;
      let arriveDist = Math.max(2.4, spec.radius + 1.2);
      if (slot.slotCount > 1) {
        const ring = Math.floor(slot.slotIndex / 6);
        const inRing = slot.slotIndex % 6;
        const inRingCount = Math.min(6, slot.slotCount - ring * 6);
        const ringRadius = 3.2 + ring * 3.8;
        const angle = (inRing / inRingCount) * Math.PI * 2 + ring * 0.52;
        moveTargetX += Math.cos(angle) * ringRadius;
        moveTargetZ += Math.sin(angle) * ringRadius;
        const targetRadial = Math.hypot(moveTargetX, moveTargetZ);
        if (targetRadial > ISLAND_BOUNDARY_RADIUS && targetRadial > 0) {
          const scale = ISLAND_BOUNDARY_RADIUS / targetRadial;
          moveTargetX *= scale;
          moveTargetZ *= scale;
        }
        arriveDist = 1.2;
      }
      const dist = Math.hypot(moveTargetX - dino.x, moveTargetZ - dino.z);
      const moveSpeed = spec.runSpeed * 0.9;
      const blockedNearSlot =
        slot.slotCount > 1 &&
        dist <= Math.max(2.4, spec.radius + 1.5) &&
        this.wouldStepOverlapTame(dino, moveTargetX, moveTargetZ, moveSpeed * dt);
      if (dist > arriveDist && !blockedNearSlot) {
        dino.aiState = "follow";
        this.moveDinoToward(dino, moveTargetX, moveTargetZ, moveSpeed, dt);
        return;
      }
      // Arrived at destination: hold position & fall through into Stance defense
      dino.whistleOrder = "stay";
      dino.preAttackOrder = "stay";
      dino.aiState = "stay";
      dino.speed = 0;
    }

    // 3. Stance-based defense (Passive never fights)
    let threat: MutableDino | null = null;
    if (dino.stance !== "passive") {
      const searchRange =
        dino.whistleOrder === "stay"
          ? spec.attackRange + 2.2
          : dino.stance === "aggressive"
            ? 18
            : 16;
      let bestDist = searchRange;
      for (const other of this.dinos) {
        if (other.tamed || other.aiState === "dead" || other.aiState === "unconscious") {
          continue;
        }
        if (Boolean(spec.aquatic) !== Boolean(DINO_SPECIES_SPECS[other.species].aquatic)) {
          continue;
        }
        const isHostile = other.aiState === "chase" || other.aiState === "attack";
        if (dino.stance === "neutral" && !isHostile) {
          continue;
        }
        const d = Math.hypot(other.x - dino.x, other.z - dino.z);
        const maxRange =
          dino.whistleOrder === "stay"
            ? spec.attackRange + DINO_SPECIES_SPECS[other.species].radius + 0.6
            : bestDist;
        if (d < Math.min(bestDist, maxRange)) {
          bestDist = d;
          threat = other;
        }
      }
    }

    if (threat) {
      const dist = Math.hypot(threat.x - dino.x, threat.z - dino.z);
      if (dist <= spec.attackRange + DINO_SPECIES_SPECS[threat.species].radius + 0.6) {
        dino.speed = 0;
        dino.yaw = lerpAngle(dino.yaw, Math.atan2(threat.x - dino.x, threat.z - dino.z), 8 * dt);
        if (dino.attackCooldown <= 0) {
          dino.attackCooldown = spec.attackCooldown;
          dino.attackTimer = 0.4;
          this.damageDino(threat, this.getDinoAttackDamage(dino), 0, true, dino.x, dino.z, dino);
        }
      } else if (dino.whistleOrder !== "stay") {
        this.moveDinoToward(dino, threat.x, threat.z, spec.runSpeed * 0.9, dt);
      }
      return;
    }

    if (dino.whistleOrder === "stay") {
      dino.aiState = "stay";
      dino.speed = 0;
      return;
    }

    dino.aiState = "follow";
    const distToPlayer = Math.hypot(this.playerX - dino.x, this.playerZ - dino.z);
    const stopDist = spec.radius + 4.2;
    const followSlot = this.getTameFormationSlot(dino, "follow");
    if (followSlot.slotCount <= 1) {
      if (distToPlayer > stopDist) {
        const moveSpeed = distToPlayer > 14 ? spec.runSpeed : spec.walkSpeed * 1.15;
        this.moveDinoToward(dino, this.playerX, this.playerZ, moveSpeed, dt);
      } else {
        dino.speed = 0;
      }
    } else {
      const ring = Math.floor(followSlot.slotIndex / 5);
      const inRing = followSlot.slotIndex % 5;
      const inRingCount = Math.min(5, followSlot.slotCount - ring * 5);
      const spreadSpan = Math.min(2.6, 0.85 * (inRingCount - 1));
      const spread = inRingCount > 1 ? (inRing / (inRingCount - 1) - 0.5) * spreadSpan : 0;
      const angle = this.playerYaw + Math.PI + spread;
      const slotDist = spec.radius + 4.8 + ring * 3.8;
      let targetX = this.playerX + Math.sin(angle) * slotDist;
      let targetZ = this.playerZ + Math.cos(angle) * slotDist;
      const targetRadial = Math.hypot(targetX, targetZ);
      if (targetRadial > ISLAND_BOUNDARY_RADIUS && targetRadial > 0) {
        const scale = ISLAND_BOUNDARY_RADIUS / targetRadial;
        targetX *= scale;
        targetZ *= scale;
      }
      const distToSlot = Math.hypot(targetX - dino.x, targetZ - dino.z);
      if (distToSlot <= 1.2) {
        dino.speed = 0;
      } else {
        const moveSpeed =
          distToSlot > 14 || distToPlayer > 14 ? spec.runSpeed : spec.walkSpeed * 1.15;
        if (
          distToSlot <= Math.max(2.0, spec.radius + 1.0) &&
          this.wouldStepOverlapTame(dino, targetX, targetZ, moveSpeed * dt)
        ) {
          dino.speed = 0;
        } else {
          this.moveDinoToward(dino, targetX, targetZ, moveSpeed, dt);
        }
      }
    }
  }

  private applyPlayerKnockback(fromX: number, fromZ: number, species: DinoSpeciesId): void {
    const impulse =
      species === "trex"
        ? 13
        : species === "trike"
          ? 11
          : species === "carno"
            ? 10.5
            : species === "raptor"
              ? 7.5
              : 0;
    if (impulse <= 0) {
      return;
    }
    const dx = this.playerX - fromX;
    const dz = this.playerZ - fromZ;
    const len = Math.max(0.05, Math.hypot(dx, dz));
    this.playerKnockVx += (dx / len) * impulse;
    this.playerKnockVz += (dz / len) * impulse;
  }

  private stepWildDinoAi(dino: MutableDino, dt: number): void {
    const spec = DINO_SPECIES_SPECS[dino.species];
    const distToPlayer = Math.hypot(this.playerX - dino.x, this.playerZ - dino.z);
    dino.aggroTimer = Math.max(0, dino.aggroTimer - dt);

    if (dino.torpor > 0) {
      dino.torpor = Math.max(0, dino.torpor - spec.torporDecayPerSec * 0.5 * dt);
    }

    // Crouch stealth reduces wild aggro detection radius to 0.6× (G1)
    const effectiveAggroRange = spec.aggroRange * (this.crouching ? 0.6 : 1.0);
    const playerWaterDepth = WATER_Y - sampleTerrainHeight(this.playerX, this.playerZ);
    const playerReachable = spec.aquatic
      ? (this.inWater || this.underwater) && playerWaterDepth >= MEGALODON_MIN_WATER_DEPTH
      : true;

    if (
      spec.temperament === "aggressive" &&
      playerReachable &&
      dino.aiState !== "chase" &&
      dino.aiState !== "attack" &&
      dino.aiState !== "flee" &&
      distToPlayer <= effectiveAggroRange &&
      this.mode === "playing"
    ) {
      dino.aiState = "chase";
      dino.aggroTimer = 12;
      if (dino.species === "trex" || dino.species === "carno") {
        dino.roarPulse = 1;
        this.emit({ type: "dino-roar", species: dino.species, intense: true });
      }
    }

    // Fleeing
    if (dino.aiState === "flee") {
      if (dino.bolaTimer > 0) {
        dino.speed = 0;
        dino.flying = false;
        return;
      }
      if (dino.aggroTimer <= 0 || distToPlayer > 28) {
        dino.aiState = "wander";
        dino.speed = 0;
        dino.flying = false;
        return;
      }
      dino.flying = Boolean(spec.flying);
      const awayX = dino.x - this.playerX;
      const awayZ = dino.z - this.playerZ;
      const len = Math.max(0.01, Math.hypot(awayX, awayZ));
      this.moveDinoToward(
        dino,
        dino.x + (awayX / len) * 10,
        dino.z + (awayZ / len) * 10,
        spec.runSpeed,
        dt,
      );
      return;
    }

    dino.flying = false;

    // Chasing / Attacking Player
    if (dino.aiState === "chase" || dino.aiState === "attack") {
      if (spec.aquatic && !playerReachable) {
        dino.aiState = "wander";
        dino.speed = 0;
        return;
      }
      if (
        !dino.isBoss &&
        (distToPlayer > Math.max(spec.aggroRange * 2.4, 48) ||
          (distToPlayer > Math.max(spec.aggroRange * 1.9, 34) && dino.aggroTimer <= 0))
      ) {
        dino.aiState = "wander";
        dino.speed = 0;
        return;
      }

      // Alpha Rex Obelisk Guardian periodic AoE Roar Shockwave (every 14s within 14m)
      if (dino.isBoss && distToPlayer <= BOSS_ROAR_RADIUS && dino.specialCooldown <= 0) {
        dino.specialCooldown = BOSS_ROAR_INTERVAL_SECONDS;
        dino.roarPulse = 1;
        this.emit({ type: "dino-roar", species: dino.species, intense: true });
        const bossMounted =
          this.mountedDinoId !== null
            ? this.dinos.find((d) => d.id === this.mountedDinoId && d.aiState !== "dead")
            : undefined;
        if (bossMounted) {
          bossMounted.stamina = Math.max(0, bossMounted.stamina - BOSS_ROAR_STAMINA_DRAIN);
          this.damageDino(bossMounted, BOSS_ROAR_DAMAGE, 0, false, dino.x, dino.z);
        } else {
          const rdx = this.playerX - dino.x;
          const rdz = this.playerZ - dino.z;
          const rLen = Math.max(0.05, Math.hypot(rdx, rdz));
          // 28 m/s initial velocity under exp(-8t) damping yields 3.5m pushback
          this.playerKnockVx += (rdx / rLen) * 28;
          this.playerKnockVz += (rdz / rLen) * 28;
          this.stamina = Math.max(0, this.stamina - BOSS_ROAR_STAMINA_DRAIN);
          this.applyPlayerDamage(BOSS_ROAR_DAMAGE, false, true, true);
        }
        if (this.isPlayingMode()) {
          this.showToast(`${dino.name} unleashes a seismic Roar Shockwave!`, "warn", 2.6);
        }
      }

      if (
        spec.rangedSpit &&
        distToPlayer >= 5.2 &&
        distToPlayer <= 13.5 &&
        dino.attackCooldown <= 0
      ) {
        dino.aiState = "attack";
        dino.attackCooldown = 2.6;
        dino.attackTimer = 0.5;
        dino.yaw = Math.atan2(this.playerX - dino.x, this.playerZ - dino.z);
        const dx = this.playerX - dino.x;
        const dy = this.playerY + 1.0 - (dino.y + 0.9);
        const dz = this.playerZ - dino.z;
        const dist3 = Math.max(0.1, Math.hypot(dx, dy, dz));
        const spitSpeed = 18;
        this.pushProjectile({
          id: `proj-${String(this.nextEntityId++)}`,
          kind: "venom",
          fromPlayer: false,
          x: dino.x + (dx / dist3) * 0.9,
          y: dino.y + 1.05,
          z: dino.z + (dz / dist3) * 0.9,
          vx: (dx / dist3) * spitSpeed,
          vy: (dy / dist3) * spitSpeed + 1.4,
          vz: (dz / dist3) * spitSpeed,
          age: 0,
          damage: Math.round(9 * (1 + (dino.level - 1) * 0.03)),
          torporDamage: 0,
        });
        this.emit({ type: "projectile-fire", kind: "venom" });
        return;
      }

      const mountedMount =
        this.mountedDinoId !== null
          ? this.dinos.find((d) => d.id === this.mountedDinoId)
          : undefined;
      const effectiveAttackRange =
        spec.attackRange +
        (mountedMount ? DINO_SPECIES_SPECS[mountedMount.species].radius * 0.6 : 0);

      if (distToPlayer <= effectiveAttackRange) {
        dino.aiState = "attack";
        dino.speed = 0;
        dino.yaw = lerpAngle(
          dino.yaw,
          Math.atan2(this.playerX - dino.x, this.playerZ - dino.z),
          9 * dt,
        );
        if (dino.attackCooldown <= 0) {
          dino.attackCooldown = spec.attackCooldown;
          dino.attackTimer = 0.45;
          const attackDmg = this.getDinoAttackDamage(dino);
          if (mountedMount) {
            const postState = this.damageDino(
              mountedMount,
              attackDmg * 0.7,
              0,
              false,
              dino.x,
              dino.z,
            );
            if (dino.species === "carno" && postState !== "dead") {
              mountedMount.bleedTimer = Math.max(mountedMount.bleedTimer, 5.0);
            }
          } else {
            this.applyPlayerKnockback(dino.x, dino.z, dino.species);
            if (dino.species === "carno") {
              this.playerBleedTimer = Math.max(this.playerBleedTimer, 5.0);
            }
            this.applyPlayerDamage(attackDmg, false, true, true);
          }
        }
      } else if (dino.bolaTimer > 0) {
        dino.speed = 0;
      } else {
        dino.aiState = "chase";
        this.moveDinoToward(dino, this.playerX, this.playerZ, spec.runSpeed * 0.86, dt);
      }
      return;
    }

    // Wild Food Chain (land non-flying non-skittish carnivores only)
    if (
      spec.diet === "carnivore" &&
      !spec.aquatic &&
      !spec.flying &&
      spec.temperament !== "skittish" &&
      !dino.isBoss &&
      dino.bolaTimer <= 0
    ) {
      let nearestPrey: MutableDino | null = null;
      let nearestPreyDist = Math.min(12, distToPlayer);
      for (const other of this.dinos) {
        if (
          other.id === dino.id ||
          other.tamed ||
          other.aiState === "dead" ||
          other.aiState === "unconscious" ||
          (other.species !== "dodo" && other.species !== "parasaur")
        ) {
          continue;
        }
        if (Math.hypot(other.x - dino.homeX, other.z - dino.homeZ) > 18) {
          continue;
        }
        const d = Math.hypot(other.x - dino.x, other.z - dino.z);
        if (d < nearestPreyDist) {
          nearestPreyDist = d;
          nearestPrey = other;
        }
      }
      if (nearestPrey) {
        const preySpec = DINO_SPECIES_SPECS[nearestPrey.species];
        if (nearestPreyDist <= spec.attackRange + preySpec.radius) {
          dino.speed = 0;
          dino.yaw = lerpAngle(
            dino.yaw,
            Math.atan2(nearestPrey.x - dino.x, nearestPrey.z - dino.z),
            8 * dt,
          );
          if (dino.attackCooldown <= 0) {
            dino.attackCooldown = spec.attackCooldown;
            dino.attackTimer = 0.4;
            this.damageDino(
              nearestPrey,
              this.getDinoAttackDamage(dino) * 0.6,
              0,
              false,
              dino.x,
              dino.z,
            );
          }
        } else {
          this.moveDinoToward(dino, nearestPrey.x, nearestPrey.z, spec.runSpeed * 0.8, dt);
        }
        return;
      }
    }

    if (dino.bolaTimer > 0) {
      dino.speed = 0;
      return;
    }
    dino.wanderTimer -= dt;
    if (dino.wanderTimer <= 0) {
      if (dino.aiState === "idle") {
        dino.aiState = "wander";
        const angle = this.nextRandom() * Math.PI * 2;
        const radius = 4 + this.nextRandom() * 9;
        const target = computeIslandBoundaryPush(
          dino.homeX + Math.cos(angle) * radius,
          dino.homeZ + Math.sin(angle) * radius,
        );
        dino.wanderTargetX = target.x;
        dino.wanderTargetZ = target.z;
        dino.wanderTimer = 3.5 + this.nextRandom() * 3.5;
      } else {
        dino.aiState = "idle";
        dino.speed = 0;
        dino.wanderTimer = 2 + this.nextRandom() * 3;
      }
    }

    if (dino.aiState === "wander") {
      const distToTarget = Math.hypot(dino.wanderTargetX - dino.x, dino.wanderTargetZ - dino.z);
      if (distToTarget < 1.2) {
        dino.aiState = "idle";
        dino.speed = 0;
      } else {
        this.moveDinoToward(dino, dino.wanderTargetX, dino.wanderTargetZ, spec.walkSpeed, dt);
      }
    }
  }

  private moveDinoToward(
    dino: MutableDino,
    targetX: number,
    targetZ: number,
    speed: number,
    dt: number,
  ): void {
    if (dino.bolaTimer > 0) {
      dino.speed = 0;
      return;
    }
    const dx = targetX - dino.x;
    const dz = targetZ - dino.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.05) {
      dino.speed = 0;
      return;
    }
    const spec = DINO_SPECIES_SPECS[dino.species];
    const effectiveSpeed = dino.slowTimer > 0 ? speed * 0.5 : speed;
    const colliderRadius = Math.min(1.4, spec.radius * 0.72);
    const desiredYaw = Math.atan2(dx, dz);
    dino.yaw = lerpAngle(dino.yaw, desiredYaw, 6 * dt);
    const stepDist = Math.min(dist, effectiveSpeed * dt);
    const dirX = dx / dist;
    const dirZ = dz / dist;

    if (spec.aquatic) {
      const cand = computeIslandBoundaryPush(dino.x + dirX * stepDist, dino.z + dirZ * stepDist);
      const nextY = sampleTerrainHeight(cand.x, cand.z);
      if (nextY <= WATER_Y - 0.85) {
        dino.x = cand.x;
        dino.z = cand.z;
        dino.y = Math.max(nextY + 0.5, Math.min(WATER_Y - 1.0, WATER_Y - 1.5));
        dino.speed = effectiveSpeed;
      } else {
        // Steer smoothly outward into deeper ocean instead of idle<->chase surf thrashing
        const outLen = Math.max(0.05, Math.hypot(dino.x, dino.z));
        const outCand = computeIslandBoundaryPush(
          dino.x + (dino.x / outLen) * stepDist,
          dino.z + (dino.z / outLen) * stepDist,
        );
        const outY = sampleTerrainHeight(outCand.x, outCand.z);
        if (outY <= WATER_Y - 0.85) {
          dino.x = outCand.x;
          dino.z = outCand.z;
          dino.y = Math.max(outY + 0.5, Math.min(WATER_Y - 1.0, WATER_Y - 1.5));
          dino.yaw = lerpAngle(dino.yaw, Math.atan2(dino.x, dino.z), 6 * dt);
        }
        dino.speed = 0;
        if (dino.aiState === "wander") {
          dino.wanderTimer = 0;
        }
      }
      return;
    }

    let resolved = this.resolveObstacleCollisions(
      dino.x + dirX * stepDist,
      dino.z + dirZ * stepDist,
      colliderRadius,
    );

    const progress = (resolved.x - dino.x) * dirX + (resolved.z - dino.z) * dirZ;
    if (stepDist > 0.02 && progress < stepDist * 0.35) {
      const steerSign = (extractTrailingNumericId(dino.id) & 1) === 0 ? 1 : -1;
      const steerAngle = desiredYaw + steerSign * (Math.PI / 3);
      const alt = this.resolveObstacleCollisions(
        dino.x + Math.sin(steerAngle) * stepDist,
        dino.z + Math.cos(steerAngle) * stepDist,
        colliderRadius,
      );
      const altProgress = (alt.x - dino.x) * dirX + (alt.z - dino.z) * dirZ;
      if (altProgress > progress) {
        resolved = alt;
        dino.yaw = lerpAngle(dino.yaw, steerAngle, 8 * dt);
      }
    }

    const nextTerrainY = sampleTerrainHeight(resolved.x, resolved.z);
    if (!dino.tamed && nextTerrainY < -0.45 && sampleTerrainHeight(dino.x, dino.z) >= -0.45) {
      const inward = computeIslandBoundaryPush(dino.x * 0.96, dino.z * 0.96);
      dino.x = inward.x;
      dino.z = inward.z;
      dino.yaw = lerpAngle(dino.yaw, Math.atan2(-dino.x, -dino.z), 8 * dt);
    } else {
      dino.x = resolved.x;
      dino.z = resolved.z;
    }
    const baseTerrainY = Math.max(sampleTerrainHeight(dino.x, dino.z), WATER_Y - spec.height * 0.4);
    dino.y = dino.flying ? baseTerrainY + 2.2 : baseTerrainY;
    dino.speed = effectiveSpeed;
  }

  // ============================================================================
  // Targeting, Focus Bracket & Context Prompts
  // ============================================================================

  private getActiveBossGuardian(): MutableDino | null {
    if (!this.bossGuardianId) {
      return null;
    }
    const boss = this.dinos.find((d) => d.id === this.bossGuardianId && d.aiState !== "dead");
    return boss ?? null;
  }

  private findAimedDino(maxRange: number, minDot: number, onlyWild = false): MutableDino | null {
    const cosPitch = Math.cos(this.playerPitch);
    const fx = Math.sin(this.playerYaw) * cosPitch;
    const fy = Math.sin(this.playerPitch);
    const fz = Math.cos(this.playerYaw) * cosPitch;
    const eyeY = this.playerY + this.getPlayerEyeHeight();

    let best: MutableDino | null = null;
    let bestScore = Infinity;

    for (const dino of this.dinos) {
      if (dino.aiState === "dead" || dino.id === this.mountedDinoId || (onlyWild && dino.tamed)) {
        continue;
      }
      const spec = DINO_SPECIES_SPECS[dino.species];
      const dx = dino.x - this.playerX;
      const dy = dino.y + spec.height * 0.55 - eyeY;
      const dz = dino.z - this.playerZ;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > maxRange + spec.radius || dist < 0.1) {
        continue;
      }
      const dot = (dx * fx + dy * fy + dz * fz) / dist;
      const effectiveMinDot = dist < 4.5 ? Math.min(minDot, 0.55) : minDot;
      if (dot >= effectiveMinDot) {
        const score = dist * (1.25 - dot);
        if (score < bestScore) {
          bestScore = score;
          best = dino;
        }
      }
    }
    return best;
  }

  private findAimedCarcass(maxRange: number): MutableDino | null {
    const fx = Math.sin(this.playerYaw);
    const fz = Math.cos(this.playerYaw);
    let best: MutableDino | null = null;
    let bestDist = Infinity;

    for (const dino of this.dinos) {
      if (dino.aiState !== "dead" || dino.carcassRemaining <= 0) {
        continue;
      }
      const spec = DINO_SPECIES_SPECS[dino.species];
      const dx = dino.x - this.playerX;
      const dz = dino.z - this.playerZ;
      const dist = Math.hypot(dx, dz);
      if (dist > maxRange + spec.radius) {
        continue;
      }
      const dot = dist > 0.05 ? (dx * fx + dz * fz) / dist : 1;
      if (dot >= 0.35 && dist < bestDist) {
        bestDist = dist;
        best = dino;
      }
    }
    return best;
  }

  private findAimedNode(maxRange: number): MutableNode | null {
    const yawFx = Math.sin(this.playerYaw);
    const yawFz = Math.cos(this.playerYaw);
    const cosPitch = Math.cos(this.playerPitch);
    const fx = yawFx * cosPitch;
    const fy = Math.sin(this.playerPitch);
    const fz = yawFz * cosPitch;
    const eyeY = this.playerY + this.getPlayerEyeHeight();

    let best: MutableNode | null = null;
    let bestDist = Infinity;

    for (const node of this.nodes) {
      if (node.depleted) {
        continue;
      }
      const nodeRadius = getResourceColliderRadius(node.kind, node.x, node.z, node.scale);
      const dx = node.x - this.playerX;
      const dz = node.z - this.playerZ;
      const horizDist = Math.hypot(dx, dz);
      if (horizDist > maxRange + nodeRadius) {
        continue;
      }
      const surfaceDist = Math.max(0, horizDist - nodeRadius);
      const horizForward = dx * yawFx + dz * yawFz;

      let dy: number;
      if (node.kind === "palm-tree") {
        const forwardAlongRay = Math.max(0, horizForward);
        const rayY = eyeY + (fy / Math.max(0.1, cosPitch)) * forwardAlongRay;
        const targetY = clamp(rayY, node.y + 0.4, node.y + 3.4, node.y + 1.4);
        dy = targetY - eyeY;
      } else {
        const centerOffsetY =
          node.kind === "boulder" || node.kind === "metal-node"
            ? 0.9
            : node.kind === "berry-bush"
              ? 0.55
              : 0.35;
        dy = node.y + centerOffsetY - eyeY;
      }

      const dist3 = Math.hypot(dx, dy, dz);
      const dot = dist3 > 0.05 ? (dx * fx + dy * fy + dz * fz) / dist3 : 1;
      const minDot = surfaceDist <= 0.35 && nodeRadius > 0 && horizForward > 0 ? 0.3 : 0.42;
      if (dot >= minDot && surfaceDist < bestDist) {
        bestDist = surfaceDist;
        best = node;
      }
    }
    return best;
  }

  private findNearbyTamedMount(maxRange: number): MutableDino | null {
    let best: MutableDino | null = null;
    let bestDist = maxRange;
    for (const dino of this.dinos) {
      if (!dino.tamed || dino.aiState === "dead" || !DINO_SPECIES_SPECS[dino.species].rideable) {
        continue;
      }
      const dist = Math.hypot(dino.x - this.playerX, dino.z - this.playerZ);
      if (dist <= bestDist) {
        bestDist = dist;
        best = dino;
      }
    }
    return best;
  }

  private refreshEnvironmentAndPrompts(): void {
    const groundY = sampleTerrainHeight(this.playerX, this.playerZ);
    this.inWater = groundY < WATER_Y - 0.05;
    this.focusedDinoId = this.findAimedDino(24, 0.84)?.id ?? null;

    if (this.placementKind !== null) {
      this.updatePlacementPreview();
      const isModular = isModularStructureKind(this.placementKind);
      this.prompt = {
        kind: "placement",
        title: isModular
          ? `Place ${this.placementTier.toUpperCase()} ${getStructureLabel(this.placementKind)} (D-Pad ↑ / 1: Tier)${this.placementSnapped ? " • SNAPPED" : ""}`
          : `Place ${getStructureLabel(this.placementKind)}`,
        primaryLabel: this.placementValid ? "Place Structure" : "Invalid Slope / Snap",
        secondaryLabel: isModular
          ? "D-Pad ↑/1 Tier • Q/E Rotate • Cancel"
          : "Rotate [Q/E] • Cancel (Refund)",
        targetId: null,
      };
      return;
    }

    if (this.mountedDinoId !== null) {
      this.prompt = {
        kind: "none",
        title: "",
        primaryLabel: "",
        secondaryLabel: null,
        targetId: null,
      };
      return;
    }

    // 1. Death Beacon recovery
    if (
      this.deathBeacon.active &&
      Math.hypot(this.deathBeacon.x - this.playerX, this.deathBeacon.z - this.playerZ) <= 4.5
    ) {
      this.prompt = {
        kind: "death-beacon",
        title: `Survivor Death Cache (${String(Math.ceil(this.deathBeacon.remainingSeconds))}s)`,
        primaryLabel: "Recover Items",
        secondaryLabel: null,
        targetId: null,
      };
      return;
    }

    // 2. Undiscovered Field Journal
    for (const journal of FIELD_JOURNALS) {
      if (
        !this.discoveredJournalIds.has(journal.id) &&
        Math.hypot(journal.x - this.playerX, journal.z - this.playerZ) <= 3.6
      ) {
        this.prompt = {
          kind: "field-journal",
          title: journal.title,
          primaryLabel: "Inspect Field Journal (2× XP)",
          secondaryLabel: null,
          targetId: journal.id,
        };
        return;
      }
    }

    // 3. Artifact Cave Pedestal (must be inside the cave chamber)
    if (
      this.artifactCaveReady &&
      isInsideArtifactCave(this.playerX, this.playerZ) &&
      Math.hypot(
        ARTIFACT_CAVE_SPEC.pedestalX - this.playerX,
        ARTIFACT_CAVE_SPEC.pedestalZ - this.playerZ,
      ) <= 3.8
    ) {
      this.prompt = {
        kind: "artifact-pedestal",
        title: "Cave Artifact Pedestal",
        primaryLabel: "Claim Island Artifact",
        secondaryLabel: null,
        targetId: "artifact-cave-pedestal",
      };
      return;
    }

    // 4. Alien Obelisk Tribute Terminal
    if (Math.hypot(OBELISK_POS.x - this.playerX, OBELISK_POS.z - this.playerZ) <= 8.5) {
      const activeBoss = this.getActiveBossGuardian();
      if (this.resources.artifact >= ARTIFACTS_REQUIRED && !this.bossDefeated && !activeBoss) {
        this.prompt = {
          kind: "summon-guardian",
          title: "Alien Obelisk Terminal",
          primaryLabel: `Summon ${BOSS_NAME}`,
          secondaryLabel: null,
          targetId: null,
        };
      } else {
        this.prompt = {
          kind: "obelisk",
          title: "Alien Obelisk Terminal",
          primaryLabel: activeBoss
            ? `Defeat ${BOSS_NAME}!`
            : this.resources.artifact >= ARTIFACTS_REQUIRED && this.bossDefeated
              ? "Activate Ascension"
              : `Tribute Artifacts (${String(this.resources.artifact)}/${String(ARTIFACTS_REQUIRED)})`,
          secondaryLabel: null,
          targetId: null,
        };
      }
      return;
    }

    // 5. Landed Supply Beacon
    for (const beacon of this.beacons) {
      if (
        beacon.landed &&
        !beacon.looted &&
        Math.hypot(beacon.x - this.playerX, beacon.z - this.playerZ) <= 5.5
      ) {
        this.prompt = {
          kind: "supply-beacon",
          title: `${beacon.tier.toUpperCase()} Supply Beacon`,
          primaryLabel: "Claim Loot & Artifact",
          secondaryLabel: null,
          targetId: beacon.id,
        };
        return;
      }
    }

    // 6. Stuck Retrievable Wooden Spear
    for (const spear of this.droppedSpears) {
      if (Math.hypot(spear.x - this.playerX, spear.z - this.playerZ) <= 3.2) {
        this.prompt = {
          kind: "pickup-spear",
          title: "Stuck Wooden Spear",
          primaryLabel: "Pick Up Spear",
          secondaryLabel: null,
          targetId: spear.id,
        };
        return;
      }
    }

    // 7. Unconscious Dino Taming
    let nearestKo: MutableDino | null = null;
    let nearestKoDist = 5.8;
    for (const dino of this.dinos) {
      if (dino.aiState === "unconscious") {
        const d = Math.hypot(dino.x - this.playerX, dino.z - this.playerZ);
        if (d <= nearestKoDist) {
          nearestKoDist = d;
          nearestKo = dino;
        }
      }
    }
    if (nearestKo) {
      const spec = DINO_SPECIES_SPECS[nearestKo.species];
      const appetiteLabel =
        nearestKo.hungerProgress >= 1
          ? spec.diet === "herbivore"
            ? "Feed Sweetberry"
            : "Feed Raw Meat"
          : `Digesting (${String(Math.round(nearestKo.hungerProgress * 100))}%)`;
      this.prompt = {
        kind: "tame-dino",
        title: `Unconscious ${nearestKo.name} (${String(Math.round(nearestKo.tameProgress))}% • TE ${String(Math.round(nearestKo.tameEffectiveness))}%)`,
        primaryLabel: appetiteLabel,
        secondaryLabel: "Feed Sedative / Drowsyberry",
        targetId: nearestKo.id,
      };
      return;
    }

    // 8. Directly-aimed Rideable Tamed Dino
    const nearbyMount = this.findNearbyTamedMount(6.4);
    const mountSecondaryHint =
      nearbyMount && nearbyMount.saddled ? `Ride ${nearbyMount.name}` : null;
    if (nearbyMount && this.focusedDinoId === nearbyMount.id) {
      this.prompt = {
        kind: "mount-dino",
        title: `Tamed ${nearbyMount.name} (Lv ${String(nearbyMount.level)})`,
        primaryLabel: nearbyMount.saddled ? "Ride Mount" : "Needs Saddle",
        secondaryLabel: "Open Inventory",
        targetId: nearbyMount.id,
      };
      return;
    }

    // 9. Interactive Modular Doorframe (higher priority than wild passive-tame dodos outside!)
    const nearbyDoor = this.structures.find(
      (s) => s.kind === "doorframe" && Math.hypot(s.x - this.playerX, s.z - this.playerZ) <= 3.4,
    );
    if (nearbyDoor) {
      this.prompt = {
        kind: "door",
        title: `${nearbyDoor.tier.toUpperCase()} Door`,
        primaryLabel: nearbyDoor.doorOpen ? "Close Door" : "Open Door",
        secondaryLabel: mountSecondaryHint ?? "Demolish (50% Refund)",
        targetId: nearbyDoor.id,
      };
      return;
    }

    // 10. Passive Taming for docile wild Dodos (G4)
    for (const dino of this.dinos) {
      if (
        !dino.tamed &&
        dino.aiState !== "dead" &&
        dino.aiState !== "unconscious" &&
        dino.aiState !== "flee" &&
        Boolean(DINO_SPECIES_SPECS[dino.species].passiveTameable) &&
        Math.hypot(dino.x - this.playerX, dino.z - this.playerZ) <= 3.6
      ) {
        this.prompt = {
          kind: "passive-tame",
          title: `Wild ${dino.name} (${String(Math.round(dino.tameProgress))}% Passive Tame)`,
          primaryLabel: "Hand-Feed Sweetberry",
          secondaryLabel: mountSecondaryHint,
          targetId: dino.id,
        };
        return;
      }
    }

    // 11. Nearby Campfire
    const campfire = this.structures.find(
      (s) => s.kind === "campfire" && Math.hypot(s.x - this.playerX, s.z - this.playerZ) <= 4.2,
    );
    if (campfire) {
      this.prompt = {
        kind: "campfire",
        title: campfire.lit ? "Campfire (Lit)" : "Campfire (Unlit)",
        primaryLabel: "Open Campfire",
        secondaryLabel: mountSecondaryHint ?? "Demolish (50% Refund)",
        targetId: campfire.id,
      };
      return;
    }

    // 12. Crafting Stations (Mortar & Pestle, Refining Forge, Smithy)
    const station = this.structures.find(
      (s) =>
        (s.kind === "mortar-pestle" || s.kind === "refining-forge" || s.kind === "smithy") &&
        Math.hypot(s.x - this.playerX, s.z - this.playerZ) <= 4.2,
    );
    if (station) {
      this.prompt = {
        kind: "station",
        title: getStructureLabel(station.kind),
        primaryLabel: `Open ${getStructureLabel(station.kind)}`,
        secondaryLabel: mountSecondaryHint ?? "Demolish (50% Refund)",
        targetId: station.id,
      };
      return;
    }

    // 13. Harvestable Dinosaur Carcass
    const carcass = this.findAimedCarcass(4.2);
    if (carcass) {
      this.prompt = {
        kind: "harvest-carcass",
        title: `${carcass.name} Carcass (${String(Math.round(carcass.carcassRemaining * 100))}%)`,
        primaryLabel: "Harvest Meat & Hide",
        secondaryLabel: mountSecondaryHint,
        targetId: carcass.id,
      };
      return;
    }

    // 14. Forageable Berry Bush, Beach Stone, or Underwater Silica Pearl
    const aimedNode = this.findAimedNode(3.8);
    if (
      aimedNode &&
      (aimedNode.kind === "berry-bush" ||
        aimedNode.kind === "beach-stone" ||
        aimedNode.kind === "silica-pearl")
    ) {
      this.prompt = {
        kind: aimedNode.kind === "berry-bush" ? "forage-bush" : "pickup-stone",
        title:
          aimedNode.kind === "berry-bush"
            ? "Wild Berry Bush"
            : aimedNode.kind === "silica-pearl"
              ? "Silica Pearl Clam"
              : "Beach Stone",
        primaryLabel:
          aimedNode.kind === "berry-bush"
            ? "Forage Berries & Fiber"
            : aimedNode.kind === "silica-pearl"
              ? "Harvest Silica Pearls"
              : "Pick Up Stone",
        secondaryLabel: mountSecondaryHint,
        targetId: aimedNode.id,
      };
      return;
    }

    // 15. Water source
    if (this.inWater || this.playerY < 0.35) {
      this.prompt = {
        kind: "drink-water",
        title: "Fresh Water",
        primaryLabel: this.hasWaterskin ? "Drink & Refill Waterskin" : "Drink Water",
        secondaryLabel: mountSecondaryHint,
        targetId: null,
      };
      return;
    }

    // 16. Storage Box
    const storageBox = this.structures.find(
      (s) => s.kind === "storage-box" && Math.hypot(s.x - this.playerX, s.z - this.playerZ) <= 4.0,
    );
    if (storageBox) {
      this.prompt = {
        kind: "storage-box",
        title: "Storage Box",
        primaryLabel: "Open Storage Box",
        secondaryLabel: mountSecondaryHint ?? "Demolish (50% Refund)",
        targetId: storageBox.id,
      };
      return;
    }

    // 17. Nearby Rideable Tamed Dino
    if (nearbyMount) {
      this.prompt = {
        kind: "mount-dino",
        title: `Tamed ${nearbyMount.name} (Lv ${String(nearbyMount.level)})`,
        primaryLabel: nearbyMount.saddled ? "Ride Mount" : "Needs Saddle",
        secondaryLabel: "Open Inventory",
        targetId: nearbyMount.id,
      };
      return;
    }

    // 18. Nearby Shelter / Modular Piece Demolish Prompt
    const nearbyShelter = this.structures.find(
      (s) =>
        (s.kind === "thatch-hut" ||
          s.kind === "wood-shelter" ||
          s.kind === "foundation" ||
          s.kind === "wall" ||
          s.kind === "roof") &&
        Math.hypot(s.x - this.playerX, s.z - this.playerZ) <= 4.8,
    );
    if (nearbyShelter) {
      this.prompt = {
        kind: "demolish-structure",
        title: getStructureLabel(nearbyShelter.kind),
        primaryLabel: "Demolish (50% Refund)",
        secondaryLabel: null,
        targetId: nearbyShelter.id,
      };
      return;
    }

    // 19. Waterskin quick sip when thirsty
    if (this.hasWaterskin && this.waterskinCharges > 0 && this.water < 85) {
      this.prompt = {
        kind: "drink-waterskin",
        title: `Waterskin (${String(this.waterskinCharges)}/${String(MAX_WATERSKIN_CHARGES)})`,
        primaryLabel: "Drink Waterskin (+45 Water)",
        secondaryLabel: null,
        targetId: null,
      };
      return;
    }

    this.prompt = {
      kind: "none",
      title: "",
      primaryLabel: "",
      secondaryLabel: null,
      targetId: null,
    };
  }

  // ============================================================================
  // Deterministic Debug & E2E Helpers
  // ============================================================================

  setPlayerPose(x: number, y: number | null, z: number, yaw: number, pitch: number): void {
    const clamped = computeIslandBoundaryPush(x, z);
    this.playerX = clamped.x;
    this.playerZ = clamped.z;
    const groundY = sampleTerrainHeight(clamped.x, clamped.z);
    const floorY = Math.max(groundY, WATER_Y - 0.65);
    this.playerY = y !== null && Number.isFinite(y) ? y : groundY;
    this.playerVy = 0;
    this.playerKnockVx = 0;
    this.playerKnockVz = 0;
    this.playerYaw = wrapAngle(yaw);
    this.playerPitch = clamp(pitch, MIN_PITCH_RAD, MAX_PITCH_RAD, 0);
    this.onGround = this.playerY <= floorY + 0.05;
    this.wasAirborne = !this.onGround;
    this.airbornePeakY = this.playerY;
    this.inWater = groundY < WATER_Y - 0.05;
    this.underwater = groundY <= WATER_Y - 0.85 && this.playerY <= WATER_Y - 1.2;
    this.footstepAccum = 0;

    if (this.mountedDinoId !== null) {
      const mount = this.dinos.find((d) => d.id === this.mountedDinoId);
      if (mount) {
        const spec = DINO_SPECIES_SPECS[mount.species];
        mount.x = clamped.x;
        mount.z = clamped.z;
        const mountFloorY = spec.flying
          ? Math.max(groundY, WATER_Y + 0.15)
          : spec.aquatic
            ? Math.max(groundY + 0.5, WATER_Y - 1.5)
            : groundY;
        if (spec.flying && y !== null && Number.isFinite(y) && y > mountFloorY + 1.2) {
          mount.y = clamp(y, mountFloorY, 46, mountFloorY);
          mount.vy = 0;
          mount.flying = true;
          mount.speed = Math.max(mount.speed, spec.walkSpeed * 2.0);
        } else if (spec.aquatic && y !== null && Number.isFinite(y)) {
          mount.y = clamp(y, groundY + 0.45, WATER_Y - 0.85, mountFloorY);
          mount.vy = 0;
        } else {
          mount.y = spec.flying ? mountFloorY : groundY;
          mount.vy = 0;
          if (spec.flying) {
            mount.flying = false;
          }
        }
        mount.yaw = this.playerYaw;
        this.playerY = mount.y + spec.height * 0.65;
        this.onGround = !mount.flying && !spec.aquatic;
        this.wasAirborne = false;
        this.airbornePeakY = this.playerY;
        if (spec.flying) {
          this.inWater = false;
          this.underwater = false;
        }
      }
    }
    this.refreshEnvironmentAndPrompts();
  }

  setTimeMinutes(minutes: number): void {
    if (!Number.isFinite(minutes)) {
      return;
    }
    this.timeMinutes = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
    this.lastDayPhase = getDayPhase(this.timeMinutes);
    this.stepVitalsAndTemperature(0.001);
  }

  grantStarterKit(): void {
    this.level = Math.max(this.level, 5);
    this.blueprintPoints = Math.max(this.blueprintPoints, 16);
    for (const spec of BLUEPRINT_SPECS) {
      this.unlockedBlueprints.add(spec.id);
    }
    this.hasPick = true;
    this.hasHatchet = true;
    this.hasTorch = true;
    this.hasClub = true;
    this.hasSlingshot = true;
    this.hasTranqBow = true;
    this.hasWaterskin = true;
    this.waterskinCharges = MAX_WATERSKIN_CHARGES;
    this.hasHideArmor = true;
    this.hasParasaurSaddle = true;
    this.hasApexSaddle = true;
    this.spearCount = Math.max(this.spearCount, 5);
    this.tranqArrowCount = Math.max(this.tranqArrowCount, 18);
    this.bolaCount = Math.max(this.bolaCount, 4);

    this.resources.thatch += 40;
    this.resources.wood += 50;
    this.resources.stone += 30;
    this.resources.flint += 25;
    this.resources.fiber += 60;
    this.resources.sweetberry += 18;
    this.resources.drowsyberry += 18;
    this.resources.rawMeat += 12;
    this.resources.cookedMeat += 10;
    this.resources.spoiledMeat += 6;
    this.resources.hide += 40;
    this.resources.sedative += 10;
    this.resources.charcoal += 4;
    this.resources.flintpowder += 4;
    this.resources.metalOre += 4;
    this.resources.metalIngot += 2;
    this.invalidateResources();
    this.invalidateUnlockedBlueprints();
    this.applySaddlesToTamedDinos();
    this.refreshEnvironmentAndPrompts();
    this.showToast("Survivor Kit granted!", "gain", 2.5);
  }

  spawnOrFocusDino(
    species: DinoSpeciesId,
    options?: {
      readonly x?: number;
      readonly z?: number;
      readonly yaw?: number;
      readonly knockedOut?: boolean;
      readonly tamed?: boolean;
      readonly saddled?: boolean;
    },
  ): string {
    const targetX = options?.x ?? this.playerX + Math.sin(this.playerYaw) * 8;
    const targetZ = options?.z ?? this.playerZ + Math.cos(this.playerYaw) * 8;
    const clamped = computeIslandBoundaryPush(targetX, targetZ);

    let dino =
      options?.tamed === false
        ? this.dinos.find(
            (d) => d.species === species && !d.tamed && !d.isBoss && d.id !== this.mountedDinoId,
          )
        : this.dinos.find((d) => d.species === species && !d.isBoss && d.id !== this.mountedDinoId);
    if (!dino) {
      const spec = DINO_SPECIES_SPECS[species];
      dino = this.createDinoFromSpawn({
        id: `dino-${species}-spawn-${String(this.nextEntityId++)}`,
        species,
        name: spec.label,
        level: 20,
        colorVariant: 0,
        x: clamped.x,
        z: clamped.z,
        yaw: options?.yaw ?? wrapAngle(this.playerYaw + Math.PI),
      });
      this.dinos.push(dino);
    } else {
      const spec = DINO_SPECIES_SPECS[species];
      dino.x = clamped.x;
      dino.z = clamped.z;
      const gY = sampleTerrainHeight(clamped.x, clamped.z);
      dino.y = spec.aquatic ? Math.max(gY + 0.5, Math.min(WATER_Y - 1.0, WATER_Y - 1.5)) : gY;
      dino.yaw = options?.yaw ?? wrapAngle(this.playerYaw + Math.PI);
      dino.hp = dino.maxHp;
      dino.speed = 0;
      dino.carcassRemaining = 0;
      dino.carcassDecayTimer = 0;
      dino.bolaTimer = 0;
      dino.bolaImmunityTimer = 0;
      dino.bleedTimer = 0;
      dino.bleedTickTimer = 0;
      dino.flying = false;
      dino.aiState = "idle";
    }

    if (options?.knockedOut) {
      this.knockOutDino(dino.id);
    }
    if (options?.tamed) {
      this.tameDino(dino.id);
    }
    if (options?.saddled) {
      dino.saddled = true;
      dino.saddleArmor = Math.max(dino.saddleArmor, 25);
      dino.metaVersion += 1;
    }

    this.refreshEnvironmentAndPrompts();
    return dino.id;
  }

  knockOutDino(dinoId: string): boolean {
    const dino = this.dinos.find((d) => d.id === dinoId && d.aiState !== "dead" && !d.isBoss);
    if (!dino) {
      return false;
    }
    if (this.mountedDinoId === dino.id) {
      this.dismountDino();
    }
    dino.tamed = false;
    dino.torpor = dino.maxTorpor;
    dino.tameEffectiveness = 100;
    dino.hungerProgress = 1;
    dino.bolaTimer = 0;
    dino.flying = false;
    dino.aiState = "unconscious";
    dino.speed = 0;
    this.emit({ type: "dino-ko", species: dino.species });
    this.refreshEnvironmentAndPrompts();
    return true;
  }

  tameDino(dinoId: string): boolean {
    const dino = this.dinos.find((d) => d.id === dinoId && d.aiState !== "dead" && !d.isBoss);
    if (!dino) {
      return false;
    }
    if (!dino.tamed) {
      this.completeDinoTame(dino);
    }
    this.refreshEnvironmentAndPrompts();
    return true;
  }

  unclaimDino(dinoId: string): boolean {
    const dino = this.dinos.find((d) => d.id === dinoId && d.tamed && d.aiState !== "dead");
    if (!dino) {
      return false;
    }

    if (this.mountedDinoId === dino.id) {
      this.dismountDino();
    }

    if (this.activeContainerId === dino.id) {
      this.activeContainerId = null;
      if (this.activeOverlay === "codex" && this.codexTab === "container") {
        this.codexTab = "dinos";
      }
    }

    let returnedItems = 0;
    for (const res of ALL_RESOURCE_IDS) {
      const qty = dino.inventory[res] ?? 0;
      if (qty > 0) {
        this.resources[res] += qty;
        returnedItems += qty;
      }
    }
    dino.inventory = {};
    dino.spoilage = createSpoilageState();
    if (returnedItems > 0) {
      this.invalidateResources();
    }

    const spec = DINO_SPECIES_SPECS[dino.species];
    dino.tamed = false;
    dino.tameProgress = 0;
    dino.tameEffectiveness = 100;
    dino.hungerProgress = 1;
    dino.saddled = false;
    dino.saddleArmor = 0;
    dino.whistleOrder = "follow";
    dino.preAttackOrder = "follow";
    dino.stance = "neutral";
    dino.flying = false;
    dino.chargeTimer = 0;
    dino.speed = 0;
    dino.homeX = dino.x;
    dino.homeZ = dino.z;
    dino.aiState = "flee";
    dino.aggroTimer = spec.temperament === "aggressive" ? 5.0 : 3.5;
    dino.wanderTimer = 0;
    dino.metaVersion += 1;

    if (this.codexTab === "dinos") {
      const remainingTamed = this.getCodexItemCount("dinos");
      this.setCodexSelection(Math.min(this.codexSelection, Math.max(0, remainingTamed - 1)));
    }

    this.emit({ type: "dino-unclaimed", species: dino.species });
    this.showToast(
      returnedItems > 0
        ? `Released ${dino.name} to the wild (returned ${String(returnedItems)} items).`
        : `Released ${dino.name} back to the wild.`,
      "info",
      3.0,
    );
    this.refreshEnvironmentAndPrompts();
    this.saveToStorage();
    return true;
  }

  mountDino(dinoId: string): boolean {
    const dino = this.dinos.find((d) => d.id === dinoId && d.tamed && d.aiState !== "dead");
    if (!dino || !DINO_SPECIES_SPECS[dino.species].rideable) {
      return false;
    }
    if (!dino.saddled) {
      return false;
    }
    if (this.mountedDinoId !== null && this.mountedDinoId !== dino.id) {
      this.dismountDino();
    }
    this.crouching = false;
    this.mountedDinoId = dino.id;
    dino.aiState = "mounted";
    this.playerX = dino.x;
    this.playerZ = dino.z;
    this.playerY = dino.y + DINO_SPECIES_SPECS[dino.species].height * 0.65;
    this.playerYaw = dino.yaw;
    this.wasAirborne = false;
    this.airbornePeakY = this.playerY;
    this.emit({ type: "dino-mount", mounted: true, species: dino.species });
    this.showToast(`Mounted ${dino.name}!`, "tame", 2.4);
    this.refreshEnvironmentAndPrompts();
    return true;
  }

  dismountDino(): boolean {
    if (this.mountedDinoId === null) {
      return false;
    }
    const dino = this.dinos.find((d) => d.id === this.mountedDinoId);
    this.mountedDinoId = null;
    if (dino) {
      const spec = DINO_SPECIES_SPECS[dino.species];
      const side = this.resolveObstacleCollisions(
        dino.x + Math.cos(dino.yaw) * (spec.radius + 1.8),
        dino.z - Math.sin(dino.yaw) * (spec.radius + 1.8),
        PLAYER_COLLIDER_RADIUS,
      );
      this.playerX = side.x;
      this.playerZ = side.z;
      const gY = sampleTerrainHeight(side.x, side.z);
      this.playerY = spec.aquatic
        ? Math.max(gY + 0.5, Math.min(WATER_Y - 0.72, dino.y))
        : Math.max(gY, WATER_Y - 0.65);
      this.onGround = !spec.aquatic;
      this.wasAirborne = false;
      this.airbornePeakY = this.playerY;
      this.inWater = isWaterAt(this.playerX, this.playerZ);
      this.underwater = gY <= WATER_Y - 0.85 && this.playerY <= WATER_Y - 1.2;
      if (dino.aiState !== "dead" && dino.hp > 0) {
        dino.aiState = dino.whistleOrder === "stay" ? "stay" : "follow";
      }
      dino.speed = 0;
      dino.chargeTimer = 0;
      if (dino.flying) {
        dino.flying = false;
        dino.y = Math.max(sampleTerrainHeight(dino.x, dino.z), WATER_Y + 0.1);
      }
      this.emit({ type: "dino-mount", mounted: false, species: dino.species });
    }
    this.refreshEnvironmentAndPrompts();
    return true;
  }

  placeStructureDirect(
    kind: StructureKind,
    x: number,
    z: number,
    yaw = 0,
    tier?: StructureTier,
  ): string {
    const clamped = computeIslandBoundaryPush(x, z);
    let y = sampleTerrainHeight(clamped.x, clamped.z);
    if (kind === "roof") {
      y += 2.8;
    }
    const created = this.createStructureRecord(kind, clamped.x, y, clamped.z, yaw, tier);
    this.structures.push(created);
    this.invalidateStructures();
    this.stats.structuresBuilt += 1;
    this.stepVitalsAndTemperature(0.001);
    this.refreshEnvironmentAndPrompts();
    return created.id;
  }

  triggerAscension(): void {
    this.resources.artifact = Math.max(this.resources.artifact, ARTIFACTS_REQUIRED);
    this.invalidateResources();
    this.mode = "ascended";
    this.activeOverlay = "none";
    this.activeContainerId = null;
    this.emit({ type: "ascension" });
    this.saveToStorage();
  }

  triggerDeath(): void {
    if (this.mode !== "playing") {
      return;
    }
    this.hp = 0;
    this.handlePlayerDeath();
  }

  clearHarvestFeed(): void {
    if (this.harvestFeed.length > 0) {
      this.harvestFeed.length = 0;
      this.invalidateHarvestFeed();
    }
  }

  clearToast(): void {
    this.toast = null;
    this.clearHarvestFeed();
  }

  resetVisualPhase(): void {
    this.awakeningProgress = 0;
    this.swingProgress = 0;
    this.hurtFlash = 0;
    let nodeChanged = false;
    for (const node of this.nodes) {
      if (node.hitShake !== 0) {
        node.hitShake = 0;
        nodeChanged = true;
      }
    }
    if (nodeChanged) {
      this.cachedNodeSnapshots = null;
    }
    for (const dino of this.dinos) {
      dino.attackTimer = 0;
      dino.roarPulse = 0;
    }
  }

  // ============================================================================
  // Active Container Snapshot Builder
  // ============================================================================

  private buildActiveContainerSnapshot(): ActiveContainerSnapshot | null {
    if (this.activeContainerId === null) {
      return null;
    }
    const st = this.structures.find(
      (s) => s.id === this.activeContainerId && isContainerStructureKind(s.kind),
    );
    if (st) {
      const canToggleLit = isBurnableStationKind(st.kind);
      const maxWeight = getStructureMaxWeight(st.kind);
      const weight = computeInventoryWeight(st.inventory, 1);
      const subtitle =
        st.kind === "campfire"
          ? st.lit
            ? `Lit • Fuel ${String(Math.ceil(st.fuelSeconds))}s • Cooks Raw Meat`
            : "Unlit • Add Thatch, Wood, or Flintpowder"
          : st.kind === "refining-forge"
            ? st.lit
              ? `Lit • Fuel ${String(Math.ceil(st.fuelSeconds))}s • Smelts 2 Ore → 1 Ingot`
              : "Unlit • Add Fuel & Metal Ore"
            : st.kind === "mortar-pestle"
              ? "Grinding Station • Sedative, Flintpowder, Gunpowder"
              : st.kind === "smithy"
                ? "Forged Workbench • Metal Tools, Pike, Crossbow, Flak"
                : "4× Slower Food Spoilage • +80 Carry Bonus";
      return {
        id: st.id,
        kind: "structure",
        title: getStructureLabel(st.kind),
        subtitle,
        structureKind: st.kind,
        dinoId: null,
        lit: st.lit,
        canToggleLit,
        fuelSeconds: Math.round(st.fuelSeconds * 10) / 10,
        maxFuelSeconds: st.maxFuelSeconds,
        processProgress: Math.round(st.processProgress * 100) / 100,
        weight,
        maxWeight,
        inventory: { ...st.inventory },
      };
    }

    const dino = this.dinos.find(
      (d) => d.id === this.activeContainerId && d.tamed && d.aiState !== "dead",
    );
    if (dino) {
      const spec = DINO_SPECIES_SPECS[dino.species];
      const weight = computeInventoryWeight(dino.inventory, spec.metalWeightMult ?? 1);
      const perk = spec.metalWeightMult ? " • -75% Metal Weight" : "";
      return {
        id: dino.id,
        kind: "dino",
        title: `${dino.name} (Lv ${String(dino.level)})`,
        subtitle: `Companion Inventory${perk} • Armor +${String(dino.saddleArmor)}`,
        structureKind: null,
        dinoId: dino.id,
        lit: false,
        canToggleLit: false,
        fuelSeconds: 0,
        maxFuelSeconds: 0,
        processProgress: 0,
        weight,
        maxWeight: dino.maxWeight,
        inventory: { ...dino.inventory },
      };
    }

    this.activeContainerId = null;
    return null;
  }

  // ============================================================================
  // Immutable Snapshot Builder
  // ============================================================================

  getSnapshot(): PrimalSnapshot {
    const totalScore = Math.max(
      0,
      this.stats.dinosTamed * 350 +
        this.stats.dinosDefeated * 120 +
        this.stats.structuresBuilt * 180 +
        this.stats.beaconsLooted * 250 +
        this.discoveredJournalIds.size * 200 +
        this.level * 150 +
        this.resources.artifact * 500 +
        (this.bossDefeated ? 600 : 0) -
        this.stats.deaths * 100,
    );
    const rank: "S" | "A" | "B" | "C" =
      totalScore >= 3200 ? "S" : totalScore >= 2200 ? "A" : totalScore >= 1300 ? "B" : "C";

    let tamedCount = 0;
    let hasRideableTame = false;
    let inCombat = false;
    let activeBoss: MutableDino | null = null;
    const prevDinos = this.cachedDinoSnapshots;
    let dinosChanged = prevDinos === null || prevDinos.length !== this.dinos.length;

    for (let i = 0; i < this.dinos.length; i += 1) {
      const d = this.dinos[i];
      if (!d) {
        continue;
      }
      if (d.tamed && d.aiState !== "dead") {
        tamedCount += 1;
        if (!hasRideableTame && DINO_SPECIES_SPECS[d.species].rideable) {
          hasRideableTame = true;
        }
      } else if (
        !inCombat &&
        !d.tamed &&
        (d.aiState === "chase" || d.aiState === "attack") &&
        Math.hypot(d.x - this.playerX, d.z - this.playerZ) <= 26
      ) {
        inCombat = true;
      }
      if (this.bossGuardianId && d.id === this.bossGuardianId && d.aiState !== "dead") {
        activeBoss = d;
      }
      if (d.cachedSnapshot === null || !isDinoSnapshotCurrent(d, d.cachedSnapshot)) {
        d.cachedMetaVersion = d.metaVersion;
        d.cachedSnapshot = buildDinoSnapshot(d);
        dinosChanged = true;
      } else if (!dinosChanged && prevDinos !== null && prevDinos[i] !== d.cachedSnapshot) {
        dinosChanged = true;
      }
    }

    let dinos: readonly DinoSnapshot[];
    if (!dinosChanged && prevDinos !== null) {
      dinos = prevDinos;
    } else {
      const nextDinos: DinoSnapshot[] = new Array<DinoSnapshot>(this.dinos.length);
      for (let i = 0; i < this.dinos.length; i += 1) {
        const d = this.dinos[i];
        if (d) {
          nextDinos[i] = d.cachedSnapshot ?? buildDinoSnapshot(d);
        }
      }
      this.cachedDinoSnapshots = nextDinos;
      dinos = nextDinos;
    }

    if (this.cachedNodeSnapshots === null) {
      this.cachedNodeSnapshots = this.nodes.map((n) => ({
        id: n.id,
        kind: n.kind,
        x: n.x,
        y: n.y,
        z: n.z,
        yaw: n.yaw,
        scale: n.scale,
        hp: n.hp,
        maxHp: n.maxHp,
        depleted: n.depleted,
        hitShake: n.hitShake,
      }));
    }
    const nodes = this.cachedNodeSnapshots;

    if (this.cachedStructureSnapshots === null) {
      this.cachedStructureSnapshots =
        this.structures.length === 0
          ? EMPTY_STRUCTURES
          : this.structures.map((s) => ({
              id: s.id,
              kind: s.kind,
              tier: s.tier,
              x: s.x,
              y: s.y,
              z: s.z,
              yaw: s.yaw,
              lit: s.lit,
              doorOpen: s.doorOpen,
              fuelSeconds: Math.round(s.fuelSeconds * 10) / 10,
              maxFuelSeconds: s.maxFuelSeconds,
              hasContainer: isContainerStructureKind(s.kind),
              inventory: { ...s.inventory },
              processProgress: Math.round(s.processProgress * 100) / 100,
            }));
    }
    const structures = this.cachedStructureSnapshots;

    if (this.cachedBeaconSnapshots === null) {
      this.cachedBeaconSnapshots =
        this.beacons.length === 0
          ? EMPTY_BEACONS
          : this.beacons.map((b) => ({
              id: b.id,
              tier: b.tier,
              x: b.x,
              z: b.z,
              groundY: b.groundY,
              currentY: b.currentY,
              landed: b.landed,
              looted: b.looted,
            }));
    }
    const beacons = this.cachedBeaconSnapshots;

    if (this.cachedProjectileSnapshots === null) {
      this.cachedProjectileSnapshots =
        this.projectiles.length === 0
          ? EMPTY_PROJECTILES
          : this.projectiles.map((p) => ({
              id: p.id,
              kind: p.kind,
              x: p.x,
              y: p.y,
              z: p.z,
              vx: p.vx,
              vy: p.vy,
              vz: p.vz,
            }));
    }
    const projectiles = this.cachedProjectileSnapshots;

    if (this.cachedDroppedSpearSnapshots === null) {
      this.cachedDroppedSpearSnapshots =
        this.droppedSpears.length === 0
          ? EMPTY_DROPPED_SPEARS
          : this.droppedSpears.map((s) => ({ ...s }));
    }
    const droppedSpears = this.cachedDroppedSpearSnapshots;

    if (this.cachedFieldJournalSnapshots === null) {
      this.cachedFieldJournalSnapshots = FIELD_JOURNALS.map((journal) => ({
        id: journal.id,
        title: journal.title,
        author: journal.author,
        excerpt: journal.excerpt,
        x: journal.x,
        y: sampleTerrainHeight(journal.x, journal.z),
        z: journal.z,
        yaw: journal.yaw,
        discovered: this.discoveredJournalIds.has(journal.id),
      }));
    }
    const fieldJournals = this.cachedFieldJournalSnapshots;

    if (this.cachedResourcesSnapshot === null) {
      this.cachedResourcesSnapshot = { ...this.resources };
    }
    const resources = this.cachedResourcesSnapshot;

    if (this.cachedHotbarSnapshot === null) {
      this.cachedHotbarSnapshot = this.buildHotbarSnapshot();
    }
    const hotbar = this.cachedHotbarSnapshot;

    if (this.cachedUnlockedBlueprintsSnapshot === null) {
      this.cachedUnlockedBlueprintsSnapshot =
        this.unlockedBlueprints.size === 0 ? EMPTY_BLUEPRINTS : [...this.unlockedBlueprints];
    }
    const unlockedBlueprints = this.cachedUnlockedBlueprintsSnapshot;

    if (this.cachedHarvestFeedSnapshot === null) {
      this.cachedHarvestFeedSnapshot =
        this.harvestFeed.length === 0
          ? EMPTY_HARVEST_FEED
          : this.harvestFeed.map((item) => ({ ...item }));
    }
    const harvestFeed = this.cachedHarvestFeedSnapshot;

    const nearObelisk =
      Math.hypot(OBELISK_POS.x - this.playerX, OBELISK_POS.z - this.playerZ) <= 28;

    const maxHp = this.getPlayerMaxHp();
    const maxStamina = this.getPlayerMaxStamina();
    const maxOxygen = this.getPlayerMaxOxygen();
    const weight = this.computePlayerWeight();
    const maxWeight = this.getPlayerMaxWeight();
    const activeJournalBanner: ActiveJournalBannerSnapshot | null = this.activeJournalBanner
      ? { ...this.activeJournalBanner }
      : null;

    return {
      worldRevision: this.worldRevision,
      mode: this.mode,
      activeOverlay: this.activeOverlay,
      codexTab: this.codexTab,
      codexSelection: this.codexSelection,
      day: this.day,
      timeMinutes: this.timeMinutes,
      dayPhase: getDayPhase(this.timeMinutes),
      biome: sampleBiome(this.playerX, this.playerZ),
      player: {
        x: this.playerX,
        y: this.playerY,
        z: this.playerZ,
        yaw: this.playerYaw,
        pitch: this.playerPitch,
        onGround: this.onGround,
        inWater: this.inWater,
        sheltered: this.sheltered,
        nearFire: this.nearFire,
        sprinting: this.sprinting,
        hp: this.hp,
        maxHp,
        stamina: this.stamina,
        maxStamina,
        food: this.food,
        maxFood: PLAYER_MAX_FOOD,
        water: this.water,
        maxWater: PLAYER_MAX_WATER,
        oxygen: Math.round(this.oxygen * 10) / 10,
        maxOxygen,
        underwater: this.underwater,
        torpor: Math.round(this.torpor * 10) / 10,
        maxTorpor: PLAYER_MAX_TORPOR,
        isUnconscious: this.isUnconscious,
        crouching: this.crouching,
        isOverweight: weight >= maxWeight,
        hasHomeShelter: this.hasHomeShelter,
        temperatureC: this.temperatureC,
        isCold: this.temperatureC < 12,
        venomTimer: this.venomTimer,
        level: this.level,
        xp: this.xp,
        xpToNext: getXpToNextLevel(this.level),
        blueprintPoints: this.blueprintPoints,
        hasHideArmor: this.hasHideArmor,
        hasFlakArmor: this.hasFlakArmor,
        hasParasaurSaddle: this.hasParasaurSaddle,
        hasApexSaddle: this.hasApexSaddle,
        hasPick: this.hasPick,
        hasMetalPick: this.hasMetalPick,
        hasHatchet: this.hasHatchet,
        hasMetalHatchet: this.hasMetalHatchet,
        hasPike: this.hasPike,
        hasTorch: this.hasTorch,
        hasClub: this.hasClub,
        hasSlingshot: this.hasSlingshot,
        hasTranqBow: this.hasTranqBow,
        hasCrossbow: this.hasCrossbow,
        selectedSlot: this.selectedSlot,
        mountedDinoId: this.mountedDinoId,
        swingProgress: this.swingProgress,
        awakeningProgress: this.awakeningProgress,
        hurtFlash: this.hurtFlash,
        placementKind: this.placementKind,
        placementPos: this.placementPos ? { ...this.placementPos } : null,
        placementValid: this.placementValid,
        placementSnapped: this.placementSnapped,
        placementTier: this.placementTier,
        statPoints: this.statPoints,
        statLevels: { ...this.statLevels },
        weight,
        maxWeight,
        isEncumbered: weight / maxWeight >= 0.85,
        isHot: this.temperatureC > 31,
        isInjured: this.hp / maxHp < 0.3,
        hasWaterskin: this.hasWaterskin,
        waterskinCharges: this.waterskinCharges,
        hasBola: this.bolaCount > 0,
        bolaCount: this.bolaCount,
        placementYawOffset: this.placementYawOffset,
        cameraView: this.cameraView,
        xpBoostTimer: Math.round(this.xpBoostTimer * 10) / 10,
        rawMeatSpoilTimer: Math.round(this.playerSpoilage.rawMeatTimer * 10) / 10,
        cookedMeatSpoilTimer: Math.round(this.playerSpoilage.cookedMeatTimer * 10) / 10,
      },
      resources,
      hotbar,
      unlockedBlueprints,
      dinos,
      focusedDinoId: this.focusedDinoId,
      nodes,
      structures,
      beacons,
      projectiles,
      droppedSpears,
      deathBeacon: {
        x: this.deathBeacon.x,
        y: this.deathBeacon.y,
        z: this.deathBeacon.z,
        active: this.deathBeacon.active,
        remainingSeconds: Math.round(this.deathBeacon.remainingSeconds),
      },
      prompt: { ...this.prompt },
      milestones: {
        survivedBuilt: (this.hasPick || this.hasMetalPick) && this.structures.length > 0,
        masteredBeasts: tamedCount >= 2 || hasRideableTame,
        artifactsCollected: this.resources.artifact,
        artifactsRequired: ARTIFACTS_REQUIRED,
      },
      whistleMode: this.whistleMode,
      whistleWheelSelection: this.whistleWheelSelection,
      whistleMoveTarget: this.whistleMoveTarget ? { ...this.whistleMoveTarget } : null,
      activeContainer: this.buildActiveContainerSnapshot(),
      fieldJournals,
      activeJournalBanner,
      artifactCave: {
        entranceX: ARTIFACT_CAVE_SPEC.entranceX,
        entranceZ: ARTIFACT_CAVE_SPEC.entranceZ,
        pedestalX: ARTIFACT_CAVE_SPEC.pedestalX,
        pedestalY: sampleTerrainHeight(ARTIFACT_CAVE_SPEC.pedestalX, ARTIFACT_CAVE_SPEC.pedestalZ),
        pedestalZ: ARTIFACT_CAVE_SPEC.pedestalZ,
        artifactReady: this.artifactCaveReady,
        respawnRemaining: Math.round(this.artifactCaveRespawn),
      },
      toast: this.toast ? { ...this.toast } : null,
      stats: {
        ...this.stats,
        totalScore,
        rank,
      },
      sandboxContinued: this.sandboxContinued,
      inCombat,
      nearObelisk,
      hasSavedRun: this.cachedHasSavedRun,
      weather: this.weather,
      harvestFeed,
      boss: {
        active: activeBoss !== null,
        guardianDinoId: activeBoss?.id ?? null,
        name: BOSS_NAME,
        hp: activeBoss?.hp ?? 0,
        maxHp: activeBoss?.maxHp ?? BOSS_MAX_HP,
        defeated: this.bossDefeated,
      },
    };
  }
}
