import type { StorageLike } from "../../shared/storage.ts";
import {
  ALL_PLAYER_STATS,
  ALL_RESOURCE_IDS,
  ARTIFACTS_REQUIRED,
  CRAFT_RECIPES,
  DAY_MINUTES,
  DINO_SPECIES_SPECS,
  ENGRAM_SPECS,
  HOTBAR_SLOT_COUNT,
  INITIAL_TIME_MINUTES,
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
  WATER_Y,
  getDayPhase,
  getXpToNextLevel,
} from "./constants.ts";
import {
  hasSavedRun as hasStoredRun,
  loadSavedRun,
  saveRun,
  type ArkSaveData,
  type SavedStructureRecord,
  type SavedTamedDinoRecord,
} from "./storage.ts";
import type {
  ActiveOverlay,
  ArkSnapshot,
  BeaconTier,
  CameraViewMode,
  ContextPromptSnapshot,
  CraftRecipeId,
  DinoAiState,
  DinoSnapshot,
  DinoSpeciesId,
  DinoStance,
  EngramId,
  GameMode,
  HarvestFeedItem,
  HotbarSlotSnapshot,
  ImplantTab,
  PlayerStatKey,
  ProjectileKind,
  ProjectileSnapshot,
  ResourceId,
  ResourceNodeKind,
  ResourceNodeSnapshot,
  SimEvent,
  SimInputFrame,
  StructureKind,
  StructureSnapshot,
  SupplyBeaconSnapshot,
  ToastSnapshot,
  ToolTierId,
  Vec3State,
  WeatherKind,
  WhistleOrder,
} from "./types.ts";
import {
  SUPPLY_BEACON_PADS,
  computeIslandBoundaryPush,
  generateInitialDinos,
  generateInitialResourceNodes,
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
  x: number;
  y: number;
  z: number;
  yaw: number;
  lit: boolean;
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
const JUMP_IMPULSE = 8.4;
const PLAYER_BASE_MAX_HP = 100;
const PLAYER_BASE_MAX_STAMINA = 100;
const PLAYER_BASE_MAX_WEIGHT = 220;
const PLAYER_MAX_FOOD = 100;
const PLAYER_MAX_WATER = 100;
const ATTACK_SWING_DURATION = 0.34;
const BEACON_START_OFFSET_Y = 58;
const BEACON_DESCENT_SPEED = 4.8;
const INITIAL_ENGRAM_POINTS = 6;
const EP_PER_LEVEL = 5;
const PLAYER_COLLIDER_RADIUS = 0.45;
const OBELISK_COLLIDER_RADIUS = 3.4;
const CAMPFIRE_COLLIDER_RADIUS = 0.52;
const STORAGE_BOX_COLLIDER_RADIUS = 0.85;
const THATCH_HUT_COLLIDER_RADIUS = 1.85;
const WOOD_SHELTER_COLLIDER_RADIUS = 2.15;
const MAX_PROJECTILES = 32;
const MAX_HARVEST_FEED = 5;
const HARVEST_FEED_DURATION = 3.5;
const CARCASS_DECAY_SECONDS = 45;
const TAME_HUNGER_REFILL_SECONDS = 2.2;
const BOLA_SNARE_SECONDS = 20;
const BOLA_IMMUNITY_SECONDS = 30;
const FALL_DAMAGE_THRESHOLD_M = 5.5;
const FALL_DAMAGE_PER_METER = 8;
const BOSS_NAME = "Alpha Rex Obelisk Guardian";
const BOSS_MAX_HP = 1150;
const BOSS_LEVEL = 15;

const BOLA_ELIGIBLE_SPECIES = new Set<DinoSpeciesId>(["dodo", "parasaur", "dilophosaur", "raptor"]);
const BEACON_TIER_ROTATION: readonly BeaconTier[] = ["white", "green", "blue", "gold"];
const STAT_LABELS: Readonly<Record<PlayerStatKey, string>> = {
  health: "Health (+20 Max HP)",
  stamina: "Stamina (+20 Max Stamina)",
  weight: "Weight (+35 Max Weight)",
  melee: "Melee (+12% Damage & Yield)",
};

const EMPTY_STRUCTURES: readonly StructureSnapshot[] = [];
const EMPTY_BEACONS: readonly SupplyBeaconSnapshot[] = [];
const EMPTY_PROJECTILES: readonly ProjectileSnapshot[] = [];
const EMPTY_HARVEST_FEED: readonly HarvestFeedItem[] = [];
const EMPTY_ENGRAMS: readonly EngramId[] = [];

function isDinoSnapshotCurrent(d: MutableDino, s: DinoSnapshot): boolean {
  return (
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
    s.isBoss === d.isBoss
  );
}

function buildDinoSnapshot(d: MutableDino): DinoSnapshot {
  const spec = DINO_SPECIES_SPECS[d.species];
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
    case "thatch-hut":
      return THATCH_HUT_COLLIDER_RADIUS;
    case "wood-shelter":
      return WOOD_SHELTER_COLLIDER_RADIUS;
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
    mejoberry: 0,
    narcoberry: 0,
    rawMeat: 0,
    cookedMeat: 0,
    hide: 0,
    narcotic: 0,
    artifact: 0,
  };
}

function createEmptyStatLevels(): Record<PlayerStatKey, number> {
  return {
    health: 0,
    stamina: 0,
    weight: 0,
    melee: 0,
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
    mountOrNarcoticPressed: false,
    hotbarDelta: 0,
    whistlePressed: false,
  };
}

/**
 * Pure headless simulation for ARK: Survival Evolved (`ark-survival`).
 * Zero DOM/WebGL/Babylon dependencies; deterministic and fully testable in Vitest.
 */
export class ArkSimulation {
  private readonly storage: StorageLike | null | undefined;
  private cachedHasSavedRun: boolean;
  private cachedNodeSnapshots: readonly ResourceNodeSnapshot[] | null = null;
  private cachedResourcesSnapshot: Readonly<Record<ResourceId, number>> | null = null;
  private cachedHotbarSnapshot: readonly HotbarSlotSnapshot[] | null = null;
  private cachedStructureSnapshots: readonly StructureSnapshot[] | null = null;
  private cachedBeaconSnapshots: readonly SupplyBeaconSnapshot[] | null = null;
  private cachedHarvestFeedSnapshot: readonly HarvestFeedItem[] | null = null;
  private cachedUnlockedEngramsSnapshot: readonly EngramId[] | null = null;
  private cachedProjectileSnapshots: readonly ProjectileSnapshot[] | null = null;
  private cachedDinoSnapshots: readonly DinoSnapshot[] | null = null;
  private readonly scratchCollisionPos = { x: 0, z: 0 };
  private worldRevision = 1;
  private mode: GameMode = "title";
  private activeOverlay: ActiveOverlay = "none";
  private implantTab: ImplantTab = "craft";
  private implantSelection = 0;

  private day = 1;
  private timeMinutes = INITIAL_TIME_MINUTES;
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
  private sheltered = false;
  private nearFire = false;
  private sprinting = false;
  private footstepAccum = 0;

  private hp = PLAYER_BASE_MAX_HP;
  private stamina = PLAYER_BASE_MAX_STAMINA;
  private food = PLAYER_MAX_FOOD;
  private water = PLAYER_MAX_WATER;
  private temperatureC = 24;
  private venomTimer = 0;

  private level = 1;
  private xp = 0;
  private engramPoints = INITIAL_ENGRAM_POINTS;
  private statPoints = 0;
  private statLevels: Record<PlayerStatKey, number> = createEmptyStatLevels();

  private hasHideArmor = false;
  private hasParasaurSaddle = false;
  private hasApexSaddle = false;
  private hasPick = false;
  private hasHatchet = false;
  private hasTorch = false;
  private hasClub = false;
  private hasSlingshot = false;
  private hasTranqBow = false;
  private hasWaterskin = false;
  private waterskinCharges = 0;
  private spearCount = 0;
  private tranqArrowCount = 0;
  private bolaCount = 0;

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
  private placementYawOffset = 0;

  private resources: Record<ResourceId, number> = createEmptyResources();
  private unlockedEngrams = new Set<EngramId>();
  private dinos: MutableDino[] = [];
  private nodes: MutableNode[] = [];
  private structures: MutableStructure[] = [];
  private beacons: MutableBeacon[] = [];
  private projectiles: MutableProjectile[] = [];
  private lootedBeaconIds = new Set<string>();
  private beaconCycleIndex = 0;

  private bossGuardianId: string | null = null;
  private bossDefeated = false;

  private deathBeacon: {
    x: number;
    y: number;
    z: number;
    active: boolean;
    dropped: Record<ResourceId, number>;
  } = {
    x: 0,
    y: 0,
    z: 0,
    active: false,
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

  getImplantTab(): ImplantTab {
    return this.implantTab;
  }

  getImplantSelection(): number {
    return this.implantSelection;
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

  private getPlayerMaxHp(): number {
    return PLAYER_BASE_MAX_HP + this.statLevels.health * 20;
  }

  private getPlayerMaxStamina(): number {
    return PLAYER_BASE_MAX_STAMINA + this.statLevels.stamina * 20;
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
    let total = 0;
    for (const key of ALL_RESOURCE_IDS) {
      total += this.resources[key] * RESOURCE_WEIGHTS[key];
    }
    return Math.round(total * 10) / 10;
  }

  private isPlayerEncumbered(): boolean {
    return this.computePlayerWeight() / this.getPlayerMaxWeight() >= 0.85;
  }

  private isPlayerInjured(): boolean {
    return this.hp / this.getPlayerMaxHp() < 0.3;
  }

  private getMeleeMultiplier(): number {
    return 1 + this.statLevels.melee * 0.12;
  }

  private getDinoAttackDamage(dino: MutableDino): number {
    const spec = DINO_SPECIES_SPECS[dino.species];
    const scaled = spec.attackDamage * (1 + (dino.level - 1) * 0.04);
    return dino.isBoss ? scaled * 1.25 : scaled;
  }

  private invalidateAllSnapshotCaches(): void {
    this.cachedNodeSnapshots = null;
    this.cachedResourcesSnapshot = null;
    this.cachedHotbarSnapshot = null;
    this.cachedStructureSnapshots = null;
    this.cachedBeaconSnapshots = null;
    this.cachedHarvestFeedSnapshot = null;
    this.cachedUnlockedEngramsSnapshot = null;
    this.cachedProjectileSnapshots = null;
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

  private invalidateUnlockedEngrams(): void {
    this.cachedUnlockedEngramsSnapshot = null;
  }

  private invalidateProjectiles(): void {
    this.cachedProjectileSnapshots = null;
  }

  private pushProjectile(proj: MutableProjectile): void {
    if (this.projectiles.length >= MAX_PROJECTILES) {
      this.projectiles.shift();
    }
    this.projectiles.push(proj);
    this.invalidateProjectiles();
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
    this.implantTab = "craft";
    this.implantSelection = 0;

    this.day = 1;
    this.timeMinutes = INITIAL_TIME_MINUTES;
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
    this.sheltered = false;
    this.nearFire = false;
    this.sprinting = false;
    this.footstepAccum = 0;

    this.statPoints = 0;
    this.statLevels = createEmptyStatLevels();
    this.hp = PLAYER_BASE_MAX_HP;
    this.stamina = PLAYER_BASE_MAX_STAMINA;
    this.food = PLAYER_MAX_FOOD;
    this.water = PLAYER_MAX_WATER;
    this.temperatureC = 24;
    this.venomTimer = 0;

    this.level = 1;
    this.xp = 0;
    this.engramPoints = INITIAL_ENGRAM_POINTS;

    this.hasHideArmor = false;
    this.hasParasaurSaddle = false;
    this.hasApexSaddle = false;
    this.hasPick = false;
    this.hasHatchet = false;
    this.hasTorch = false;
    this.hasClub = false;
    this.hasSlingshot = false;
    this.hasTranqBow = false;
    this.hasWaterskin = false;
    this.waterskinCharges = 0;
    this.spearCount = 0;
    this.tranqArrowCount = 0;
    this.bolaCount = 0;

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
    this.placementYawOffset = 0;

    this.resources = createEmptyResources();
    this.unlockedEngrams.clear();
    this.structures = [];
    this.beacons = [];
    this.projectiles = [];
    this.lootedBeaconIds.clear();
    this.beaconCycleIndex = 0;
    this.bossGuardianId = null;
    this.bossDefeated = false;
    this.deathBeacon = {
      x: 0,
      y: 0,
      z: 0,
      active: false,
      dropped: createEmptyResources(),
    };
    this.whistleMode = "follow";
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
    const levelScale = 1 + (spec.level - 1) * 0.04;
    const maxHp = spec.maxHpOverride ?? Math.round(def.baseHp * levelScale);
    const maxTorpor = Math.round(def.baseTorpor * (1 + (spec.level - 1) * 0.025));
    const maxStamina = def.baseStamina;
    const groundY = sampleTerrainHeight(spec.x, spec.z);
    return {
      id: spec.id,
      species: spec.species,
      name: spec.name,
      level: spec.level,
      colorVariant: spec.colorVariant % 4,
      x: spec.x,
      y: groundY,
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
      stamina: maxStamina,
      maxStamina,
      tameProgress: 0,
      tamed: false,
      saddled: false,
      aiState: "idle",
      whistleOrder: "follow",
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
      cachedSnapshot: null,
    };
  }

  // ============================================================================
  // Lifecycle, Save / Load & Overlays
  // ============================================================================

  startNewRun(): void {
    this.resetWorldState("playing");
    this.showToast(
      "You awaken on The Island. Inspect your Specimen Implant, then punch a palm or pick stones!",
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
    this.playerY = Math.max(
      saved.player.y,
      sampleTerrainHeight(this.playerX, this.playerZ),
      WATER_Y - 0.65,
    );
    this.airbornePeakY = this.playerY;
    this.wasAirborne = false;
    this.inWater = isWaterAt(this.playerX, this.playerZ);
    this.playerYaw = saved.player.yaw;
    this.playerPitch = saved.player.pitch;
    this.hp = clamp(saved.player.hp, 1, this.getPlayerMaxHp());
    this.stamina = clamp(saved.player.stamina, 0, this.getPlayerMaxStamina());
    this.food = clamp(saved.player.food, 0, PLAYER_MAX_FOOD);
    this.water = clamp(saved.player.water, 0, PLAYER_MAX_WATER);
    this.level = saved.player.level;
    this.xp = saved.player.xp;
    this.engramPoints = saved.player.engramPoints;
    this.hasHideArmor = saved.player.hasHideArmor;
    this.hasParasaurSaddle = saved.player.hasParasaurSaddle;
    this.hasApexSaddle = saved.player.hasApexSaddle;
    this.selectedSlot = clamp(saved.player.selectedSlot, 0, HOTBAR_SLOT_COUNT - 1, 0);
    this.hasPick = saved.player.hasPick;
    this.hasHatchet = saved.player.hasHatchet;
    this.hasTorch = saved.player.hasTorch;
    this.hasClub = saved.player.hasClub;
    this.hasSlingshot = saved.player.hasSlingshot;
    this.hasTranqBow = saved.player.hasTranqBow;
    this.hasWaterskin = Boolean(saved.player.hasWaterskin);
    this.waterskinCharges = this.hasWaterskin
      ? clamp(saved.player.waterskinCharges ?? 0, 0, MAX_WATERSKIN_CHARGES, 0)
      : 0;
    this.spearCount = saved.player.spearCount;
    this.tranqArrowCount = saved.player.tranqArrowCount;
    this.bolaCount = saved.player.bolaCount ?? 0;

    for (const key of ALL_RESOURCE_IDS) {
      this.resources[key] = saved.resources[key];
    }
    for (const engram of saved.unlockedEngrams) {
      this.unlockedEngrams.add(engram);
    }
    this.structures = saved.structures.map((s) => ({ ...s }));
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

    // Advance nextEntityId past any restored numeric suffixes so new structures/dinos never collide
    let maxExistingId = this.nextEntityId - 1;
    for (const st of this.structures) {
      maxExistingId = Math.max(maxExistingId, extractTrailingNumericId(st.id));
    }
    for (const dino of this.dinos) {
      maxExistingId = Math.max(maxExistingId, extractTrailingNumericId(dino.id));
    }
    this.nextEntityId = Math.max(1, maxExistingId + 1);
    this.invalidateAllSnapshotCaches();

    this.refreshEnvironmentAndPrompts();
    this.showToast("Island progress restored.", "info", 3.0);
    return true;
  }

  private applySavedDino(dino: MutableDino, saved: SavedTamedDinoRecord): void {
    const spec = DINO_SPECIES_SPECS[dino.species];
    dino.level = saved.level;
    dino.maxHp = Math.round(spec.baseHp * (1 + (saved.level - 1) * 0.04));
    dino.x = saved.x;
    dino.z = saved.z;
    dino.y = Math.max(sampleTerrainHeight(saved.x, saved.z), WATER_Y - spec.height * 0.4);
    dino.yaw = saved.yaw;
    dino.hp = clamp(saved.hp, 1, dino.maxHp);
    dino.stamina = clamp(saved.stamina, 0, dino.maxStamina);
    dino.tamed = true;
    dino.tameProgress = 100;
    dino.saddled = saved.saddled || this.hasSaddleFor(dino.species);
    dino.whistleOrder = saved.whistleOrder;
    dino.stance = saved.stance ?? "neutral";
    dino.aiState = saved.whistleOrder;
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
      x: s.x,
      y: s.y,
      z: s.z,
      yaw: s.yaw,
      lit: s.lit,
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
        whistleOrder: d.whistleOrder,
        stance: d.stance,
      }));

    // Refund any unplaced ghost structure materials into the saved resource snapshot
    const savedResources: Record<ResourceId, number> = { ...this.resources };
    if (this.placementKind !== null) {
      const pendingRecipe = CRAFT_RECIPES.find((r) => r.id === this.placementKind);
      if (pendingRecipe) {
        for (const [key, qty] of Object.entries(pendingRecipe.costs) as [
          ResourceId,
          number | undefined,
        ][]) {
          if (qty !== undefined) {
            savedResources[key] += qty;
          }
        }
      }
    }

    // Never persist a 1-HP death-loop state: if saving while dead, save safe respawn pose & vitals
    const isDeadSave = this.mode === "dead";
    const safePoint = isDeadSave
      ? this.computeSafeRespawnPoint()
      : { x: this.playerX, y: this.playerY, z: this.playerZ };

    const payload: ArkSaveData = {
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
        level: this.level,
        xp: this.xp,
        engramPoints: this.engramPoints,
        statPoints: this.statPoints,
        statLevels: { ...this.statLevels },
        hasHideArmor: this.hasHideArmor,
        hasParasaurSaddle: this.hasParasaurSaddle,
        hasApexSaddle: this.hasApexSaddle,
        selectedSlot: this.selectedSlot,
        hasPick: this.hasPick,
        hasHatchet: this.hasHatchet,
        hasTorch: this.hasTorch,
        hasClub: this.hasClub,
        hasSlingshot: this.hasSlingshot,
        hasTranqBow: this.hasTranqBow,
        hasWaterskin: this.hasWaterskin,
        waterskinCharges: this.waterskinCharges,
        spearCount: this.spearCount,
        tranqArrowCount: this.tranqArrowCount,
        bolaCount: this.bolaCount,
      },
      resources: savedResources,
      unlockedEngrams: [...this.unlockedEngrams],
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
            },
          }
        : {}),
      whistleMode: this.whistleMode,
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
    }
  }

  setPaused(paused: boolean): void {
    if (paused && this.mode === "playing") {
      this.mode = "paused";
      this.activeOverlay = "none";
      this.saveToStorage();
    } else if (!paused && this.mode === "paused") {
      this.mode = "playing";
    }
  }

  openImplant(tab?: ImplantTab): void {
    if (this.mode !== "playing") {
      return;
    }
    this.activeOverlay = "implant";
    if (tab) {
      this.implantTab = tab;
      this.implantSelection = 0;
    }
  }

  closeImplant(): void {
    this.activeOverlay = "none";
  }

  setImplantTab(tab: ImplantTab): void {
    if (this.implantTab !== tab) {
      this.implantTab = tab;
      this.implantSelection = 0;
    }
  }

  setImplantSelection(index: number): void {
    const count = this.getImplantItemCount(this.implantTab);
    if (count <= 0) {
      this.implantSelection = 0;
      return;
    }
    const idx = Number.isFinite(index) ? Math.trunc(index) : 0;
    this.implantSelection = ((idx % count) + count) % count;
  }

  private getImplantItemCount(tab: ImplantTab): number {
    if (tab === "craft") {
      return CRAFT_RECIPES.length;
    }
    if (tab === "engrams") {
      return ENGRAM_SPECS.length;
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
    return 1;
  }

  // ============================================================================
  // Progression, Stats, Engrams, Crafting & Placement
  // ============================================================================

  private awardXp(amount: number): void {
    if (amount <= 0 || this.mode !== "playing") {
      return;
    }
    this.xp += Math.round(amount);
    let leveled = false;
    while (this.xp >= getXpToNextLevel(this.level)) {
      this.xp -= getXpToNextLevel(this.level);
      this.level += 1;
      this.engramPoints += EP_PER_LEVEL;
      this.statPoints += 1;
      this.hp = Math.min(this.getPlayerMaxHp(), this.hp + 25);
      this.stamina = this.getPlayerMaxStamina();
      leveled = true;
    }
    if (leveled) {
      this.awakeningProgress = 0.75;
      this.emit({ type: "level-up", level: this.level });
      this.showToast(
        `Level Up! Survivor Lv ${String(this.level)} (+1 Stat Point, +${String(EP_PER_LEVEL)} EP)`,
        "level",
        3.8,
      );
      this.saveToStorage();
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
    }
    this.showToast(`Upgraded ${STAT_LABELS[stat]}!`, "level", 2.6);
    this.saveToStorage();
    return true;
  }

  unlockEngram(engram: EngramId): boolean {
    if (this.unlockedEngrams.has(engram)) {
      return false;
    }
    const spec = ENGRAM_SPECS.find((e) => e.id === engram);
    if (!spec) {
      return false;
    }
    if (this.level < spec.minLevel || this.engramPoints < spec.epCost) {
      this.showToast(
        this.level < spec.minLevel
          ? `Requires Survivor Lv ${String(spec.minLevel)}`
          : `Needs ${String(spec.epCost)} Engram Points`,
        "warn",
      );
      return false;
    }
    this.engramPoints -= spec.epCost;
    this.unlockedEngrams.add(engram);
    this.invalidateUnlockedEngrams();
    this.emit({ type: "craft-item", recipe: engram });
    this.showToast(`Engram Learned: ${spec.label}`, "gain");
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

  private isPermanentRecipeOwned(recipeId: CraftRecipeId): boolean {
    switch (recipeId) {
      case "stone-pick":
        return this.hasPick;
      case "stone-hatchet":
        return this.hasHatchet;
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
      case "hide-armor":
        return this.hasHideArmor;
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
    if (recipe.requiresEngram && !this.unlockedEngrams.has(recipe.requiresEngram)) {
      this.showToast("Unlock this Engram first in the Engrams tab.", "warn");
      return false;
    }
    if (recipe.requiresCampfire && !this.nearFire) {
      this.showToast("Stand near a lit Campfire to cook meat.", "warn");
      return false;
    }
    if (!this.canAffordCosts(recipe.costs)) {
      this.showToast(`Missing materials for ${recipe.label}.`, "warn");
      return false;
    }

    if (
      recipeId === "campfire" ||
      recipeId === "thatch-hut" ||
      recipeId === "storage-box" ||
      recipeId === "wood-shelter"
    ) {
      if (this.placementKind !== null) {
        this.cancelPlacement();
      }
      this.deductCosts(recipe.costs);
      this.placementKind = recipeId;
      this.placementYawOffset = 0;
      this.activeOverlay = "none";
      this.refreshEnvironmentAndPrompts();
      this.showToast(
        `Placing ${recipe.label} — Attack to place, Q/E to rotate, Cancel to refund.`,
        "info",
      );
      return true;
    }

    this.deductCosts(recipe.costs);
    switch (recipeId) {
      case "stone-pick":
        this.hasPick = true;
        this.selectedSlot = 0;
        break;
      case "stone-hatchet":
        this.hasHatchet = true;
        this.selectedSlot = 1;
        break;
      case "torch":
        this.hasTorch = true;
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
      case "wooden-club":
        this.hasClub = true;
        this.selectedSlot = 3;
        break;
      case "bola":
        this.bolaCount += 2;
        this.selectedSlot = 6;
        break;
      case "slingshot":
        this.hasSlingshot = true;
        this.selectedSlot = 3;
        break;
      case "tranq-bow":
        this.hasTranqBow = true;
        this.tranqArrowCount += 6;
        this.selectedSlot = 3;
        break;
      case "tranq-arrows":
        this.tranqArrowCount += 5;
        break;
      case "narcotic":
        this.resources.narcotic += 2;
        break;
      case "cook-meat":
        this.resources.cookedMeat += 1;
        break;
      case "hide-armor":
        this.hasHideArmor = true;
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
    this.refreshEnvironmentAndPrompts();
    return true;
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
    this.invalidateStructures();
    const recipe = CRAFT_RECIPES.find((r) => r.id === removed.kind);
    if (recipe) {
      this.refundCosts(recipe.costs, 0.5);
    }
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
    const recipe = CRAFT_RECIPES.find((r) => r.id === this.placementKind);
    if (recipe) {
      this.refundCosts(recipe.costs);
    }
    this.placementKind = null;
    this.placementPos = null;
    this.placementValid = false;
    this.placementYawOffset = 0;
    this.showToast("Placement cancelled (materials refunded).", "info", 2.2);
    this.refreshEnvironmentAndPrompts();
  }

  private updatePlacementPreview(): void {
    if (!this.placementKind) {
      this.placementPos = null;
      this.placementValid = false;
      return;
    }
    const dist =
      this.placementKind === "campfire" || this.placementKind === "storage-box" ? 4.2 : 6.4;
    const rawX = this.playerX + Math.sin(this.playerYaw) * dist;
    const rawZ = this.playerZ + Math.cos(this.playerYaw) * dist;
    const clamped = computeIslandBoundaryPush(rawX, rawZ);
    const y = sampleTerrainHeight(clamped.x, clamped.z);
    const slope = sampleTerrainSlope(clamped.x, clamped.z);

    let valid = !clamped.hitBoundary && y >= 0.15 && slope <= 0.55;
    if (valid && Math.hypot(clamped.x - OBELISK_POS.x, clamped.z - OBELISK_POS.z) < 9.5) {
      valid = false;
    }
    if (valid) {
      for (const st of this.structures) {
        if (Math.hypot(st.x - clamped.x, st.z - clamped.z) < 3.2) {
          valid = false;
          break;
        }
      }
    }

    this.placementPos = { x: clamped.x, y, z: clamped.z };
    this.placementValid = valid;
  }

  private confirmPlacement(): boolean {
    if (!this.placementKind || !this.placementPos) {
      return false;
    }
    this.updatePlacementPreview();
    if (!this.placementValid) {
      this.showToast("Need flatter dry ground away from other structures.", "warn", 2.2);
      return false;
    }
    const kind = this.placementKind;
    const id = `struct-${kind}-${String(this.nextEntityId++)}`;
    this.structures.push({
      id,
      kind,
      x: this.placementPos.x,
      y: this.placementPos.y,
      z: this.placementPos.z,
      yaw: wrapAngle(this.playerYaw + Math.PI + this.placementYawOffset),
      lit: kind === "campfire",
    });
    this.invalidateStructures();
    this.stats.structuresBuilt += 1;
    this.placementKind = null;
    this.placementPos = null;
    this.placementValid = false;
    this.placementYawOffset = 0;

    const xpMap: Readonly<Record<StructureKind, number>> = {
      campfire: 30,
      "storage-box": 32,
      "thatch-hut": 45,
      "wood-shelter": 60,
    };
    const toastMap: Readonly<Record<StructureKind, string>> = {
      campfire: "Campfire lit!",
      "storage-box": "Storage Box placed! (+80 carry weight capacity)",
      "thatch-hut": "Thatch Hut built! Respawn bed registered.",
      "wood-shelter": "Wood Shelter built! Superior warmth (+11°C) & respawn bed registered.",
    };
    this.awardXp(xpMap[kind]);
    this.emit({ type: "place-structure", kind });
    this.showToast(toastMap[kind], "gain");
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
        return this.hasPick ? "stone-pick" : "fists";
      case 1:
        return this.hasHatchet ? "stone-hatchet" : "fists";
      case 2:
        return this.spearCount > 0 ? "wooden-spear" : "fists";
      case 3: {
        const ko = this.resolveKnockoutSlot();
        return ko.unlocked ? ko.itemId : "fists";
      }
      case 4:
        return this.hasTorch ? "torch" : "fists";
      case 5: {
        const hasFood = this.resources.cookedMeat + this.resources.mejoberry > 0;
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

  private buildHotbarSnapshot(): readonly HotbarSlotSnapshot[] {
    const foodCount = this.resources.cookedMeat + this.resources.mejoberry;
    const ko = this.resolveKnockoutSlot();

    return [
      {
        index: 0,
        role: "pick",
        itemId: this.hasPick ? "stone-pick" : "fists",
        label: this.hasPick ? "Stone Pick" : "Fists",
        unlocked: true,
        count: null,
      },
      {
        index: 1,
        role: "hatchet",
        itemId: "stone-hatchet",
        label: "Hatchet",
        unlocked: this.hasHatchet,
        count: null,
      },
      {
        index: 2,
        role: "spear",
        itemId: "wooden-spear",
        label: "Spear",
        unlocked: this.spearCount > 0,
        count: this.spearCount,
      },
      {
        index: 3,
        role: "knockout",
        itemId: ko.itemId,
        label: ko.label,
        unlocked: ko.unlocked,
        count: ko.count,
      },
      {
        index: 4,
        role: "torch",
        itemId: "torch",
        label: "Torch",
        unlocked: this.hasTorch,
        count: null,
      },
      {
        index: 5,
        role: "food",
        itemId: "food",
        label: this.resources.cookedMeat > 0 ? "Cooked Meat" : "Berries",
        unlocked: foodCount > 0 || (this.hasWaterskin && this.waterskinCharges > 0),
        count: foodCount,
      },
      {
        index: 6,
        role: "bola",
        itemId: "bola",
        label: "Bola",
        unlocked: this.bolaCount > 0,
        count: this.bolaCount,
      },
    ];
  }

  whistleAll(order?: WhistleOrder): void {
    const nextOrder: WhistleOrder = order ?? (this.whistleMode === "follow" ? "stay" : "follow");
    this.whistleMode = nextOrder;
    let affected = 0;
    for (const dino of this.dinos) {
      if (dino.tamed && dino.aiState !== "dead" && dino.id !== this.mountedDinoId) {
        dino.whistleOrder = nextOrder;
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
    if (dino.id !== this.mountedDinoId) {
      dino.aiState = order;
    }
    this.emit({ type: "whistle", order });
    this.showToast(
      `${dino.name}: ${order === "follow" ? "Following you" : "Holding position"}`,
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
    this.footstepAccum = 0;
    this.hp = this.getPlayerMaxHp();
    this.stamina = this.getPlayerMaxStamina();
    this.food = PLAYER_MAX_FOOD;
    this.water = PLAYER_MAX_WATER;
    this.venomTimer = 0;
    this.hurtFlash = 0;
    this.mountedDinoId = null;
    if (this.projectiles.length > 0) {
      this.projectiles.length = 0;
      this.invalidateProjectiles();
    }
    this.mode = "playing";
    this.activeOverlay = "none";

    // Prevent spawn-camping death loops: de-aggro wild predators and nudge any right on top of respawn
    for (const dino of this.dinos) {
      if (dino.tamed || dino.aiState === "dead" || dino.aiState === "unconscious") {
        continue;
      }
      if (dino.aiState === "chase" || dino.aiState === "attack") {
        dino.aiState = "wander";
        dino.aggroTimer = 0;
        dino.speed = 0;
      }
      if (DINO_SPECIES_SPECS[dino.species].temperament === "aggressive") {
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
    this.showToast("Sandbox mode active — continue exploring and taming The Island!", "tame", 3.8);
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

    // Advance 24h day-night clock
    this.timeMinutes += safeDt * MINUTES_PER_REAL_SECOND;
    if (this.timeMinutes >= DAY_MINUTES) {
      this.timeMinutes -= DAY_MINUTES;
      this.day += 1;
      this.showToast(`Day ${String(this.day)} dawns over The Island.`, "info", 3.0);
    }

    // Dynamic weather cycle (frozen when setWeather() is explicitly invoked)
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

    // Decay transient visual timers
    this.awakeningProgress = Math.max(0, this.awakeningProgress - safeDt * 0.5);
    this.hurtFlash = Math.max(0, this.hurtFlash - safeDt * 2.2);
    this.attackCooldown = Math.max(0, this.attackCooldown - safeDt);
    if (this.swingProgress > 0) {
      this.swingProgress = Math.max(0, this.swingProgress - safeDt / ATTACK_SWING_DURATION);
    }

    // Hotbar, camera view, placement rotation & whistle commands
    if (Number.isFinite(input.hotbarDelta) && input.hotbarDelta !== 0) {
      this.selectHotbarSlot(this.selectedSlot + Math.sign(input.hotbarDelta));
    }
    if (input.toggleCameraPressed) {
      this.toggleCameraView();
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

    // Look rotation
    const safeYawDelta = Number.isFinite(input.lookYawDelta) ? input.lookYawDelta : 0;
    const safePitchDelta = Number.isFinite(input.lookPitchDelta) ? input.lookPitchDelta : 0;
    this.playerYaw = wrapAngle(this.playerYaw + safeYawDelta);
    this.playerPitch = clamp(this.playerPitch + safePitchDelta, MIN_PITCH_RAD, MAX_PITCH_RAD, 0);

    // Movement (mounted or on-foot)
    if (this.mountedDinoId !== null) {
      this.stepMountedMovement(safeDt, input);
    } else {
      this.stepFootMovement(safeDt, input);
    }

    // Placement preview update
    if (this.placementKind !== null) {
      this.updatePlacementPreview();
    }

    // Update environment (shelter, campfire, weather, temperature, vitals)
    const stillPlaying = this.stepVitalsAndTemperature(safeDt);

    // Handle player actions
    if (stillPlaying) {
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

  private isPlayingMode(): boolean {
    return this.mode === "playing";
  }

  private resolveObstacleCollisions(
    rawX: number,
    rawZ: number,
    entityRadius: number,
  ): { readonly x: number; readonly z: number } {
    const pos = this.scratchCollisionPos;
    pos.x = rawX;
    pos.z = rawZ;

    // 1. Solid Alien Obelisk hexagonal Tribute Pedestal
    pushOutFromObstacle(pos, OBELISK_POS.x, OBELISK_POS.z, OBELISK_COLLIDER_RADIUS, entityRadius);

    // 2. Non-depleted boulders & palm trunks (berry bushes & beach stones remain pass-through)
    for (const node of this.nodes) {
      if (node.depleted) {
        continue;
      }
      if (node.kind === "boulder") {
        pushOutFromObstacle(pos, node.x, node.z, 0.95 * node.scale, entityRadius);
      } else if (node.kind === "palm-tree") {
        pushOutFromObstacle(pos, node.x, node.z, 0.35 * node.scale, entityRadius);
      }
    }

    // 3. Solid placed structures (campfire, storage-box, thatch-hut, wood-shelter)
    for (const st of this.structures) {
      pushOutFromObstacle(pos, st.x, st.z, getStructureColliderRadius(st.kind), entityRadius);
    }

    return computeIslandBoundaryPush(pos.x, pos.z);
  }

  private stepFootMovement(dt: number, input: SimInputFrame): void {
    const prevX = this.playerX;
    const prevZ = this.playerZ;
    const rawMoveY = Number.isFinite(input.moveY) ? input.moveY : 0;
    const rawMoveX = Number.isFinite(input.moveX) ? input.moveX : 0;
    const forwardInput = clamp(-rawMoveY, -1, 1, 0);
    const strafeInput = clamp(rawMoveX, -1, 1, 0);
    const inputMag = Math.hypot(forwardInput, strafeInput);
    const normForward = inputMag > 1 ? forwardInput / inputMag : forwardInput;
    const normStrafe = inputMag > 1 ? strafeInput / inputMag : strafeInput;

    const encumbered = this.isPlayerEncumbered();
    const injured = this.isPlayerInjured();
    const wantsSprint =
      input.sprint && inputMag > 0.15 && this.stamina > 4 && !this.inWater && !encumbered;
    this.sprinting = wantsSprint;

    let moveSpeed = this.inWater ? SWIM_SPEED : wantsSprint ? SPRINT_SPEED : WALK_SPEED;
    if (encumbered) {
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
    } else {
      const regen = inputMag > 0.1 ? 14 : 22;
      this.stamina = Math.min(maxStamina, this.stamina + regen * dt);
    }

    const groundY = sampleTerrainHeight(this.playerX, this.playerZ);
    const floorY = Math.max(groundY, WATER_Y - 0.65);

    if (input.jumpPressed && this.onGround && !encumbered && !injured && this.stamina >= 10) {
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
    if (this.inWater && this.hasWaterskin && this.waterskinCharges < MAX_WATERSKIN_CHARGES) {
      this.waterskinCharges = MAX_WATERSKIN_CHARGES;
      this.invalidateHotbar();
    }

    // Footstep telemetry on ground or shallow water
    if (this.onGround || this.inWater) {
      const moved = Math.hypot(this.playerX - prevX, this.playerZ - prevZ);
      this.footstepAccum += moved;
      if (this.footstepAccum >= 2.4) {
        this.footstepAccum -= 2.4;
        const surface: "sand" | "dirt" | "water" = this.inWater
          ? "water"
          : sampleBiome(this.playerX, this.playerZ) === "south-beach"
            ? "sand"
            : "dirt";
        this.emit({ type: "footstep", surface, mounted: false });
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
    const spec = DINO_SPECIES_SPECS[mount.species];
    const rawMoveY = Number.isFinite(input.moveY) ? input.moveY : 0;
    const rawMoveX = Number.isFinite(input.moveX) ? input.moveX : 0;
    const forwardInput = clamp(-rawMoveY, -1, 1, 0);
    const strafeInput = clamp(rawMoveX, -1, 1, 0);
    const inputMag = Math.hypot(forwardInput, strafeInput);

    // Smoothly align mount heading with player camera look when moving
    if (inputMag > 0.1 || mount.chargeTimer > 0) {
      mount.yaw = lerpAngle(mount.yaw, this.playerYaw, 8 * dt);
    }

    const charging = mount.chargeTimer > 0;
    mount.chargeTimer = Math.max(0, mount.chargeTimer - dt);

    const wantsSprint =
      (input.sprint || charging) && (inputMag > 0.1 || charging) && mount.stamina > 5;
    this.sprinting = wantsSprint;
    const baseSpeed = wantsSprint ? spec.runSpeed : spec.walkSpeed;
    const speedMult = charging ? 1.45 : 1.0;

    const sinY = Math.sin(this.playerYaw);
    const cosY = Math.cos(this.playerYaw);
    const fwd = charging ? 1 : forwardInput;
    const str = charging ? 0 : strafeInput;
    const mag = Math.hypot(fwd, str);
    const nf = mag > 1 ? fwd / mag : fwd;
    const ns = mag > 1 ? str / mag : str;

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

    // Charge impact damage + knockback on wild dinos, plus Trike charge bush/palm smash!
    if (charging) {
      const mountDmg = this.getDinoAttackDamage(mount);
      for (const target of this.dinos) {
        if (target.id === mount.id || target.tamed || target.aiState === "dead") {
          continue;
        }
        const dist = Math.hypot(target.x - mount.x, target.z - mount.z);
        if (dist <= spec.radius + DINO_SPECIES_SPECS[target.species].radius + 1.8) {
          const postHitState = this.damageDino(target, mountDmg * 1.4, 24, true, mount.x, mount.z);
          if (mount.species === "trike" && postHitState !== "dead") {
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
            this.harvestNodeForMount(node, mount.species);
          }
        }
      }
    }

    // Sync player onto mount back
    this.playerX = mount.x;
    this.playerY = mount.y + spec.height * 0.65;
    this.playerZ = mount.z;
    this.onGround = mount.y <= floorY + 0.05;
    this.wasAirborne = false;
    this.airbornePeakY = this.playerY;
    this.inWater = groundY < WATER_Y - 0.05;
    this.stamina = Math.min(this.getPlayerMaxStamina(), this.stamina + 16 * dt);

    if (this.onGround || this.inWater) {
      const moved = Math.hypot(mount.x - prevX, mount.z - prevZ);
      this.footstepAccum += moved;
      if (this.footstepAccum >= 2.6) {
        this.footstepAccum -= 2.6;
        const surface: "sand" | "dirt" | "water" = this.inWater
          ? "water"
          : sampleBiome(mount.x, mount.z) === "south-beach"
            ? "sand"
            : "dirt";
        this.emit({ type: "footstep", surface, mounted: true });
      }
    }
  }

  private stepVitalsAndTemperature(dt: number): boolean {
    this.nearFire = this.structures.some(
      (s) =>
        s.kind === "campfire" && s.lit && Math.hypot(s.x - this.playerX, s.z - this.playerZ) <= 9,
    );
    let shelterWarmth = 0;
    for (const s of this.structures) {
      const dist = Math.hypot(s.x - this.playerX, s.z - this.playerZ);
      if (s.kind === "wood-shelter" && dist <= 6.5) {
        shelterWarmth = Math.max(shelterWarmth, 11);
      } else if (s.kind === "thatch-hut" && dist <= 5.5) {
        shelterWarmth = Math.max(shelterWarmth, 8);
      }
    }
    this.sheltered = shelterWarmth > 0;

    // Smooth sinusoidal 24h ambient temperature curve: 26°C at 13:00 (780m), 7°C at 01:00 (60m)
    const phaseRad = ((this.timeMinutes - 780) / DAY_MINUTES) * Math.PI * 2;
    let temp = 16.5 + 9.5 * Math.cos(phaseRad);
    temp -= Math.max(0, this.playerY - 4) * 0.35;
    if (this.weather === "rain") {
      temp -= 4;
    }
    if (this.nearFire || (this.selectedSlot === 4 && this.hasTorch)) {
      temp += 14;
    }
    temp += shelterWarmth;
    if (this.hasHideArmor) {
      temp += 4;
    }
    this.temperatureC = Math.round(temp * 10) / 10;

    const isCold = this.temperatureC < 12;
    const isHot = this.temperatureC > 31;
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

    let hpDelta = 0;
    if (this.venomTimer > 0) {
      this.venomTimer = Math.max(0, this.venomTimer - dt);
      hpDelta -= 2.2 * dt;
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
      // Environmental/status ticks bypass Hide Armor (armor is strictly combat-only)
      this.applyPlayerDamage(-hpDelta, this.venomTimer > 0, false, false);
    } else if (hpDelta > 0) {
      this.hp = Math.min(this.getPlayerMaxHp(), this.hp + hpDelta);
    }
    return this.mode === "playing";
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
    const mult = armorApplies && this.hasHideArmor ? 0.65 : 1.0;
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

    // Refund any pending unplaced structure so materials are never permanently destroyed on death
    if (this.placementKind !== null) {
      const pendingRecipe = CRAFT_RECIPES.find((r) => r.id === this.placementKind);
      if (pendingRecipe) {
        this.refundCosts(pendingRecipe.costs);
      }
      this.placementKind = null;
      this.placementPos = null;
      this.placementValid = false;
      this.placementYawOffset = 0;
    }

    // Cleanly release mounted dino back to its whistle stance
    if (this.mountedDinoId !== null) {
      const mount = this.dinos.find((d) => d.id === this.mountedDinoId);
      if (mount && mount.aiState !== "dead" && mount.hp > 0) {
        mount.aiState = mount.whistleOrder;
        mount.speed = 0;
        mount.chargeTimer = 0;
      }
      this.mountedDinoId = null;
    }

    this.mode = "dead";
    this.activeOverlay = "none";
    this.stats.deaths += 1;

    // Drop half of basic gatherables into a recoverable Death Beacon (keep artifacts & all tools/engrams!)
    // Preserve & merge any previously unclaimed Death Beacon stash so consecutive deaths never wipe loot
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
      if (input.mountOrNarcoticPressed) {
        this.dismountDino();
        return;
      }
      if (input.primaryPressed) {
        this.performMountPrimaryAttack();
      } else if (input.secondaryPressed) {
        this.performMountSpecial();
      }
      return;
    }

    // Context interact (X / R)
    if (input.interactPressed) {
      this.handleContextInteract();
    }

    // Context-gated demolish vs. Mount / Feed Narcotic (Y / Q)
    if (input.demolishPressed || input.mountOrNarcoticPressed) {
      this.refreshEnvironmentAndPrompts();
      const nearbyMount = this.findNearbyTamedMount(6.4);
      const hasNearbySaddledMount = nearbyMount !== null && nearbyMount.saddled;
      const canDemolishFromPrompt =
        this.prompt.kind === "demolish-structure" ||
        (this.prompt.kind === "storage-box" && !hasNearbySaddledMount);

      if (input.demolishPressed && canDemolishFromPrompt) {
        this.demolishNearestStructure(this.prompt.targetId);
      } else if (input.mountOrNarcoticPressed) {
        this.handleMountOrNarcotic();
      }
    }

    // Primary attack / harvest / shoot / eat / throw bola
    if ((input.primaryPressed || input.primaryHeld) && this.attackCooldown <= 0) {
      this.handlePrimaryUse(input.primaryPressed);
    }

    // Secondary action: throw Wooden Spear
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

  private handlePrimaryUse(isPress: boolean): void {
    const tool = this.getActiveTool();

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
      if (this.bolaCount <= 0) {
        this.showToast("Out of Bolas! Craft more in Implant Menu.", "warn", 2.0);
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
      if (this.resources.stone <= 0) {
        this.showToast("Out of Stones for Slingshot!", "warn", 2.0);
        return;
      }
      this.resources.stone -= 1;
      this.invalidateResources();
      this.firePlayerProjectile("stone", 32, 16, 48);
      this.attackCooldown = 0.5;
      this.swingProgress = 1;
      return;
    }

    if (tool === "tranq-bow") {
      if (!isPress) {
        return;
      }
      if (this.tranqArrowCount <= 0) {
        this.showToast("Out of Tranq Arrows! Craft more in Implant Menu.", "warn", 2.4);
        return;
      }
      this.tranqArrowCount -= 1;
      this.invalidateHotbar();
      this.firePlayerProjectile("tranq-arrow", 42, 22, 135);
      this.attackCooldown = 0.55;
      this.swingProgress = 1;
      return;
    }

    // Melee swing (fists, pick, hatchet, spear poke, club, torch)
    this.swingProgress = 1;
    this.attackCooldown = tool === "wooden-spear" ? 0.38 : 0.42;
    this.stamina = Math.max(0, this.stamina - 4);
    this.emit({ type: "weapon-swing", tool });

    // 1. Check melee hit against live wild dinos first (tamed companions never body-block player swings)
    const meleeRange = tool === "wooden-spear" ? 4.4 : 3.4;
    const hitDino = this.findAimedDino(meleeRange, 0.72, true);
    if (hitDino) {
      const { damage, torpor } = this.getMeleeStats(tool);
      const meleeMult = this.getMeleeMultiplier();
      this.damageDino(
        hitDino,
        Math.round(damage * meleeMult),
        Math.round(torpor * meleeMult),
        true,
        this.playerX,
        this.playerZ,
      );
      return;
    }

    // 2. Check melee harvest against dead wild dino carcasses
    const hitCarcass = this.findAimedCarcass(meleeRange + 0.5);
    if (hitCarcass) {
      this.harvestCarcass(hitCarcass, tool, false);
      return;
    }

    // 3. Check melee harvest against resource nodes
    const hitNode = this.findAimedNode(3.6);
    if (hitNode) {
      this.harvestNode(hitNode, tool);
    }
  }

  private getMeleeStats(tool: ToolTierId): { readonly damage: number; readonly torpor: number } {
    switch (tool) {
      case "wooden-spear":
        return { damage: 34, torpor: 4 };
      case "wooden-club":
        return { damage: 10, torpor: 46 };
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
    const hasFood = this.resources.cookedMeat > 0 || this.resources.mejoberry > 0;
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
    } else if (this.resources.mejoberry > 0) {
      this.resources.mejoberry -= 1;
      this.invalidateResources();
      this.food = Math.min(PLAYER_MAX_FOOD, this.food + 12);
      this.water = Math.min(PLAYER_MAX_WATER, this.water + 4);
      this.attackCooldown = 0.32;
      this.emit({ type: "eat-food" });
      this.showToast("Ate Mejoberry (+12 Food, +4 Water)", "gain", 1.8);
    }
  }

  private harvestCarcass(dino: MutableDino, tool: ToolTierId, carnivoreMount: boolean): void {
    if (dino.aiState !== "dead" || dino.carcassRemaining <= 0) {
      return;
    }
    const spec = DINO_SPECIES_SPECS[dino.species];
    const sizeScale = Math.max(1, Math.min(4, Math.round(spec.baseHp / 120)));
    const meleeMult = carnivoreMount ? 1 : this.getMeleeMultiplier();

    let meatGain: number;
    let hideGain: number;
    if (carnivoreMount) {
      meatGain = Math.round(3 * sizeScale);
      hideGain = Math.round(2 * sizeScale);
    } else if (tool === "stone-pick") {
      // Pick favors Raw Meat
      meatGain = Math.max(2, Math.round(2 * sizeScale * meleeMult));
      hideGain = Math.max(1, Math.round(1 * sizeScale * meleeMult));
    } else if (tool === "stone-hatchet") {
      // Hatchet favors Hide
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
    const damage = tool === "fists" ? 18 : 26;
    const meleeMult = this.getMeleeMultiplier();
    const scaleQty = (base: number): number => Math.max(1, Math.round(base * meleeMult));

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
        // Bare-hand recoil bypasses Hide Armor!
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
      } else if (tool === "stone-hatchet") {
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
        this.invalidateResources();
        this.pushHarvestFeed("thatch", thatchGain);
        this.pushHarvestFeed("wood", woodGain);
        this.showToast(`+${String(thatchGain)} Thatch, +${String(woodGain)} Wood`, "gain", 1.8);
      }
      this.awardXp(6);
    } else if (node.kind === "boulder") {
      if (tool === "stone-hatchet") {
        const stoneGain = scaleQty(4);
        const flintGain = scaleQty(1);
        this.resources.stone += stoneGain;
        this.resources.flint += flintGain;
        this.pushHarvestFeed("stone", stoneGain);
        this.pushHarvestFeed("flint", flintGain);
        this.showToast(`+${String(stoneGain)} Stone, +${String(flintGain)} Flint`, "gain", 1.8);
      } else if (tool === "stone-pick") {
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
      const mejoGain = scaleQty(2);
      const narcoGain = scaleQty(2);
      this.resources.fiber += fiberGain;
      this.resources.mejoberry += mejoGain;
      this.resources.narcoberry += narcoGain;
      this.pushHarvestFeed("fiber", fiberGain);
      this.pushHarvestFeed("mejoberry", mejoGain);
      this.pushHarvestFeed("narcoberry", narcoGain);
      this.showToast(
        `+${String(fiberGain)} Fiber, +${String(mejoGain)} Mejoberry, +${String(narcoGain)} Narcoberry`,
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

  private harvestNodeForMount(node: MutableNode, species: DinoSpeciesId): void {
    const spec = DINO_SPECIES_SPECS[species];
    if (spec.diet !== "herbivore") {
      this.harvestNode(node, "stone-hatchet");
      return;
    }
    node.hp = Math.max(0, node.hp - (species === "trike" ? 45 : 30));
    node.hitShake = 1;
    const depleted = node.hp <= 0;
    if (depleted) {
      node.depleted = true;
      node.respawnTimer = NODE_RESPAWN_SECONDS;
    }
    this.cachedNodeSnapshots = null;

    if (node.kind === "berry-bush") {
      const mult = species === "trike" ? 2.5 : 2.0;
      const fiberGain = Math.round(4 * mult);
      const mejoGain = Math.round(2 * mult);
      const narcoGain = Math.round(2 * mult);
      this.resources.fiber += fiberGain;
      this.resources.mejoberry += mejoGain;
      this.resources.narcoberry += narcoGain;
      this.pushHarvestFeed("fiber", fiberGain);
      this.pushHarvestFeed("mejoberry", mejoGain);
      this.pushHarvestFeed("narcoberry", narcoGain);
      this.awardXp(7);
      this.showToast(
        `${spec.label} gathered +${String(mejoGain)} Mejoberry, +${String(narcoGain)} Narcoberry, +${String(fiberGain)} Fiber!`,
        "gain",
        1.8,
      );
    } else if (node.kind === "palm-tree") {
      const thatchGain = species === "trike" ? 8 : 5;
      const woodGain = species === "trike" ? 4 : 2;
      this.resources.thatch += thatchGain;
      this.resources.wood += woodGain;
      this.pushHarvestFeed("thatch", thatchGain);
      this.pushHarvestFeed("wood", woodGain);
      this.awardXp(7);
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
      y: this.playerY + PLAYER_EYE_HEIGHT - 0.1 + dirY * 0.8,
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
      this.deathBeacon.dropped = createEmptyResources();
      this.emit({ type: "beacon-loot" });
      this.showToast("Recovered all items from your Death Beacon!", "gain", 3.0);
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
          `Obelisk requires ${String(ARTIFACTS_REQUIRED)} Island Artifacts (${String(this.resources.artifact)}/${String(ARTIFACTS_REQUIRED)}). Loot Supply Beacons or conquer the T-Rex!`,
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

    if (p.kind === "campfire") {
      if (this.resources.rawMeat > 0) {
        this.resources.rawMeat -= 1;
        this.resources.cookedMeat += 1;
        this.invalidateResources();
        this.pushHarvestFeed("cookedMeat", 1);
        this.awardXp(10);
        this.emit({ type: "craft-item", recipe: "cook-meat" });
        this.showToast("Roasted 1 Cooked Meat over the Campfire!", "gain", 2.2);
      } else {
        this.showToast("Campfire crackling warmly. Bring Raw Meat to cook.", "info", 2.2);
      }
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

    if (p.kind === "storage-box") {
      this.showToast(
        `Storage Box active: +${String(this.getStorageBoxWeightBonus())} carry weight capacity.`,
        "info",
        2.4,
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

  private handleMountOrNarcotic(): void {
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

    // Mount nearby tamed rideable saddled dino
    const candidate = this.findNearbyTamedMount(6.8);
    if (candidate) {
      if (!candidate.saddled) {
        const spec = DINO_SPECIES_SPECS[candidate.species];
        const needed = spec.saddleType === "parasaur" ? "Parasaur Saddle" : "Apex Saddle";
        this.showToast(
          `Craft a ${needed} in the Implant Menu to ride ${candidate.name}!`,
          "warn",
          3.0,
        );
        return;
      }
      this.mountDino(candidate.id);
    }
  }

  private feedUnconsciousDino(dino: MutableDino, narcoticMode: boolean): void {
    if (dino.feedCooldown > 0) {
      return;
    }
    const spec = DINO_SPECIES_SPECS[dino.species];

    if (narcoticMode) {
      if (this.resources.narcotic > 0) {
        this.resources.narcotic -= 1;
        this.invalidateResources();
        dino.torpor = Math.min(dino.maxTorpor, dino.torpor + dino.maxTorpor * 0.48);
        dino.feedCooldown = 0.6;
        this.emit({ type: "dino-feed", narcotic: true });
        this.showToast(`Fed Narcotic to ${dino.name} (Torpor boosted!)`, "info", 2.2);
      } else if (this.resources.narcoberry > 0) {
        this.resources.narcoberry -= 1;
        this.invalidateResources();
        dino.torpor = Math.min(dino.maxTorpor, dino.torpor + dino.maxTorpor * 0.2);
        dino.feedCooldown = 0.5;
        this.emit({ type: "dino-feed", narcotic: true });
        this.showToast(`Fed Narcoberry to ${dino.name} (+20% Torpor)`, "info", 2.0);
      } else {
        this.showToast("Need Narcoberries or Narcotic to keep dino asleep!", "warn", 2.2);
      }
      return;
    }

    // Hunger pacing check (first bite is instant at hungerProgress === 1, then refills over 2.2s)
    if (dino.hungerProgress < 1) {
      this.showToast(
        `${dino.name} is digesting... (${String(Math.round(dino.hungerProgress * 100))}% appetite)`,
        "info",
        1.6,
      );
      return;
    }

    // Feeding taming food (Raw Meat > Cooked Meat for carnivores; Mejoberry for herbivores)
    let gain: number;
    let tePenalty: number;
    if (spec.diet === "herbivore") {
      if (this.resources.mejoberry <= 0) {
        this.showToast("Gather Mejoberries from bushes to tame herbivores!", "warn", 2.4);
        return;
      }
      this.resources.mejoberry -= 1;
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
    this.emit({ type: "dino-feed", narcotic: false });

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
      dino.maxHp = Math.round(spec.baseHp * (1 + (dino.level - 1) * 0.04));
      dino.maxStamina = Math.round(spec.baseStamina * (1 + bonusLevels * 0.02));
    }
    dino.tamed = true;
    dino.tameProgress = 100;
    dino.torpor = 0;
    dino.bolaTimer = 0;
    dino.hp = dino.maxHp;
    dino.stamina = dino.maxStamina;
    dino.saddled = this.hasSaddleFor(dino.species);
    dino.whistleOrder = this.whistleMode;
    dino.stance = "neutral";
    dino.aiState = this.whistleMode;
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
      this.resources.mejoberry += 6;
      this.resources.narcotic += 2;
      this.resources.cookedMeat += 2;
    } else if (beacon.tier === "green") {
      this.resources.narcotic += 3;
      this.resources.flint += 8;
      this.resources.hide += 8;
      this.resources.cookedMeat += 3;
    } else if (beacon.tier === "blue") {
      this.resources.narcotic += 5;
      this.resources.hide += 12;
      this.resources.wood += 12;
      this.tranqArrowCount += 6;
    } else {
      this.resources.narcotic += 6;
      this.resources.cookedMeat += 6;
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
          this.damageDino(target, mountDmg, 10, true, mount.x, mount.z);
          hitLiveTarget = true;
        }
      }
    }

    // 2. Carnivore mounts harvest nearby dead carcasses for bonus meat & hide!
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
          return;
        }
      }
    }

    // 3. Role-based mounted node harvesting (Herbivores excel at berries/fiber/thatch/wood!)
    let bestNode: MutableNode | null = null;
    let bestNodeDist = reach;
    for (const node of this.nodes) {
      if (node.depleted) {
        continue;
      }
      const dx = node.x - mount.x;
      const dz = node.z - mount.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= bestNodeDist) {
        const dot = dist > 0.05 ? (dx * fx + dz * fz) / dist : 1;
        if (dot >= 0.05) {
          bestNodeDist = dist;
          bestNode = node;
        }
      }
    }
    if (bestNode) {
      this.harvestNodeForMount(bestNode, mount.species);
    }
  }

  private performMountSpecial(): void {
    const mount = this.dinos.find((d) => d.id === this.mountedDinoId && d.aiState !== "dead");
    if (!mount || mount.specialCooldown > 0) {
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
    } else if (mount.species === "trex") {
      let scared = 0;
      for (const target of this.dinos) {
        if (target.id === mount.id || target.tamed || target.aiState === "dead") {
          continue;
        }
        const dist = Math.hypot(target.x - mount.x, target.z - mount.z);
        if (dist <= 22) {
          const postHitState = this.damageDino(target, 22, 16, true, mount.x, mount.z);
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
          : "T-Rex Apex Roar echoes across The Island!",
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
      const gravity = proj.kind === "venom" ? 8.5 : proj.kind === "bola" ? 11 : 14;
      proj.vy -= gravity * dt;
      proj.x += proj.vx * dt;
      proj.y += proj.vy * dt;
      proj.z += proj.vz * dt;

      let remove = proj.age >= 3.2;
      const groundY = sampleTerrainHeight(proj.x, proj.z);
      if (proj.y <= groundY) {
        remove = true;
      }

      if (!remove && proj.fromPlayer) {
        for (const dino of this.dinos) {
          if (dino.tamed || dino.aiState === "dead") {
            continue;
          }
          const spec = DINO_SPECIES_SPECS[dino.species];
          const horiz = Math.hypot(proj.x - dino.x, proj.z - dino.z);
          const vert = Math.abs(proj.y - (dino.y + spec.height * 0.55));
          if (horiz <= spec.radius + 0.65 && vert <= spec.height * 0.75 + 0.5) {
            if (proj.kind === "bola") {
              this.applyBolaHit(dino);
            } else {
              this.damageDino(
                dino,
                proj.damage,
                proj.torporDamage,
                true,
                proj.x - proj.vx * 0.05,
                proj.z - proj.vz * 0.05,
              );
            }
            remove = true;
            break;
          }
        }
      } else if (!remove && !proj.fromPlayer) {
        const horiz = Math.hypot(proj.x - this.playerX, proj.z - this.playerZ);
        if (horiz <= 1.25 && Math.abs(proj.y - (this.playerY + 1.0)) <= 1.5) {
          this.venomTimer = Math.max(this.venomTimer, 4.5);
          this.applyPlayerDamage(proj.damage, true, true, true);
          remove = true;
        }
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
    this.emit({ type: "bola-trap", species: dino.species });
    this.showToast(`Snared ${dino.name} with Bola (${String(BOLA_SNARE_SECONDS)}s)!`, "tame", 2.6);
  }

  private alertNearbyKin(struck: MutableDino): void {
    if (struck.species === "trike") {
      for (const other of this.dinos) {
        if (
          other.id !== struck.id &&
          !other.tamed &&
          other.species === "trike" &&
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

  private damageDino(
    dino: MutableDino,
    damage: number,
    torporDamage: number,
    fromPlayer: boolean,
    attackerX?: number,
    attackerZ?: number,
  ): DinoAiState {
    if (dino.aiState === "dead") {
      return dino.aiState;
    }
    const spec = DINO_SPECIES_SPECS[dino.species];

    // Triceratops bony frontal frill deflects frontal strikes (0.35× damage)
    let effectiveDamage = damage;
    let effectiveTorpor = torporDamage;
    if (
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

    // Striking an unconscious wild dino severely penalizes Taming Effectiveness (-28%)
    if (!dino.tamed && dino.aiState === "unconscious" && effectiveDamage > 0) {
      dino.tameEffectiveness = Math.max(0, Math.round((dino.tameEffectiveness - 28) * 10) / 10);
    }

    dino.hp = Math.max(0, dino.hp - effectiveDamage);

    if (dino.hp <= 0) {
      dino.aiState = "dead";
      dino.speed = 0;
      dino.bolaTimer = 0;
      if (this.mountedDinoId === dino.id) {
        this.dismountDino();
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
        this.showToast(
          `Your tamed ${dino.name} (Lv ${String(dino.level)}) was killed!`,
          "warn",
          4.5,
        );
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
      this.emit({ type: "dino-hit", species: dino.species, torporHit: false });
      return dino.aiState;
    }

    // Apply torpor if wild & non-boss
    if (!dino.tamed && !dino.isBoss && effectiveTorpor > 0 && dino.aiState !== "unconscious") {
      dino.torpor = Math.min(dino.maxTorpor, dino.torpor + effectiveTorpor);
      if (dino.torpor >= dino.maxTorpor) {
        dino.aiState = "unconscious";
        dino.speed = 0;
        dino.attackTimer = 0;
        dino.bolaTimer = 0;
        dino.tameEffectiveness = 100;
        dino.hungerProgress = 1;
        this.emit({ type: "dino-ko", species: dino.species });
        this.showToast(
          `${dino.name} knocked unconscious! Feed ${spec.diet === "herbivore" ? "Mejoberries" : "Raw Meat"} to tame!`,
          "tame",
          3.8,
        );
        return dino.aiState;
      }
    }

    this.emit({ type: "dino-hit", species: dino.species, torporHit: effectiveTorpor >= 25 });

    // React to being struck + Herd/Pack Aggro (only aggro onto player when struck by player/tame!)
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
              dino.y = sampleTerrainHeight(dino.x, dino.z);
              dino.hp = dino.maxHp;
              dino.torpor = 0;
              dino.tameProgress = 0;
              dino.tameEffectiveness = 100;
              dino.hungerProgress = 1;
              dino.bolaTimer = 0;
              dino.bolaImmunityTimer = 0;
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
  }

  private stepTamedDinoAi(dino: MutableDino, dt: number): void {
    const spec = DINO_SPECIES_SPECS[dino.species];
    dino.hp = Math.min(dino.maxHp, dino.hp + 1.5 * dt);
    dino.stamina = Math.min(dino.maxStamina, dino.stamina + 18 * dt);

    // Passive stance never fights!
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
          this.damageDino(threat, this.getDinoAttackDamage(dino), 0, true, dino.x, dino.z);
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
    if (distToPlayer > stopDist) {
      const moveSpeed = distToPlayer > 14 ? spec.runSpeed : spec.walkSpeed * 1.15;
      this.moveDinoToward(dino, this.playerX, this.playerZ, moveSpeed, dt);
    } else {
      dino.speed = 0;
    }
  }

  private applyPlayerKnockback(fromX: number, fromZ: number, species: DinoSpeciesId): void {
    const impulse =
      species === "trex" ? 13 : species === "trike" ? 11 : species === "raptor" ? 7.5 : 0;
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

    // Passive torpor decay while awake
    if (dino.torpor > 0) {
      dino.torpor = Math.max(0, dino.torpor - spec.torporDecayPerSec * 0.5 * dt);
    }

    // Check aggro acquisition for aggressive predators
    if (
      spec.temperament === "aggressive" &&
      dino.aiState !== "chase" &&
      dino.aiState !== "attack" &&
      dino.aiState !== "flee" &&
      distToPlayer <= spec.aggroRange &&
      this.mode === "playing"
    ) {
      dino.aiState = "chase";
      dino.aggroTimer = 12;
      if (dino.species === "trex") {
        dino.roarPulse = 1;
        this.emit({ type: "dino-roar", species: "trex", intense: true });
      }
    }

    // Fleeing
    if (dino.aiState === "flee") {
      if (dino.bolaTimer > 0) {
        dino.speed = 0;
        return;
      }
      if (dino.aggroTimer <= 0 || distToPlayer > 28) {
        dino.aiState = "wander";
        dino.speed = 0;
        return;
      }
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

    // Chasing / Attacking Player
    if (dino.aiState === "chase" || dino.aiState === "attack") {
      if (
        !dino.isBoss &&
        (distToPlayer > Math.max(spec.aggroRange * 2.4, 48) ||
          (distToPlayer > Math.max(spec.aggroRange * 1.9, 34) && dino.aggroTimer <= 0))
      ) {
        dino.aiState = "wander";
        dino.speed = 0;
        return;
      }

      // Dilophosaur mid-range venom spit (allowed even while bola-snared if in range)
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
            this.damageDino(mountedMount, attackDmg * 0.7, 0, false, dino.x, dino.z);
          } else {
            this.applyPlayerKnockback(dino.x, dino.z, dino.species);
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

    // Wild Food Chain: wild carnivores opportunistically hunt nearby wild herbivores (< 12m) within home territory
    if (spec.diet === "carnivore" && !dino.isBoss && dino.bolaTimer <= 0) {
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
        // Keep jungle/highland predators leashed to their own territory so they never stray onto South Beach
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

    // Idle / Wander around home territory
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
    const colliderRadius = Math.min(1.4, spec.radius * 0.72);
    const desiredYaw = Math.atan2(dx, dz);
    dino.yaw = lerpAngle(dino.yaw, desiredYaw, 6 * dt);
    const stepDist = Math.min(dist, speed * dt);
    const dirX = dx / dist;
    const dirZ = dz / dist;

    let resolved = this.resolveObstacleCollisions(
      dino.x + dirX * stepDist,
      dino.z + dirZ * stepDist,
      colliderRadius,
    );

    // Obstacle-aware tangent steering when direct path is blocked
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
    // Keep wild dinos out of deep ocean so fleeing targets never become unreachable offshore
    if (!dino.tamed && nextTerrainY < -0.45 && sampleTerrainHeight(dino.x, dino.z) >= -0.45) {
      const inward = computeIslandBoundaryPush(dino.x * 0.96, dino.z * 0.96);
      dino.x = inward.x;
      dino.z = inward.z;
      dino.yaw = lerpAngle(dino.yaw, Math.atan2(-dino.x, -dino.z), 8 * dt);
    } else {
      dino.x = resolved.x;
      dino.z = resolved.z;
    }
    dino.y = Math.max(sampleTerrainHeight(dino.x, dino.z), WATER_Y - spec.height * 0.4);
    dino.speed = speed;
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
    const eyeY = this.playerY + PLAYER_EYE_HEIGHT;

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
    const cosPitch = Math.cos(this.playerPitch);
    const fx = Math.sin(this.playerYaw) * cosPitch;
    const fy = Math.sin(this.playerPitch);
    const fz = Math.cos(this.playerYaw) * cosPitch;
    const eyeY = this.playerY + PLAYER_EYE_HEIGHT;

    let best: MutableNode | null = null;
    let bestDist = Infinity;

    for (const node of this.nodes) {
      if (node.depleted) {
        continue;
      }
      const dx = node.x - this.playerX;
      const dz = node.z - this.playerZ;
      const horizDist = Math.hypot(dx, dz);
      if (horizDist > maxRange) {
        continue;
      }
      const centerOffsetY =
        node.kind === "palm-tree"
          ? 1.4
          : node.kind === "boulder"
            ? 0.9
            : node.kind === "berry-bush"
              ? 0.55
              : 0.35;
      const dy = node.y + centerOffsetY - eyeY;
      const dist3 = Math.hypot(dx, dy, dz);
      const dot = dist3 > 0.05 ? (dx * fx + dy * fy + dz * fz) / dist3 : 1;
      if (dot >= 0.42 && horizDist < bestDist) {
        bestDist = horizDist;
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
    this.inWater = sampleTerrainHeight(this.playerX, this.playerZ) < WATER_Y - 0.05;
    this.focusedDinoId = this.findAimedDino(24, 0.84)?.id ?? null;

    if (this.placementKind !== null) {
      this.updatePlacementPreview();
      this.prompt = {
        kind: "placement",
        title: `Place ${getStructureLabel(this.placementKind)}`,
        primaryLabel: this.placementValid ? "Place Structure" : "Invalid Slope / Ground",
        secondaryLabel: "Rotate [Q/E] • Cancel (Refund)",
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
        title: "Survivor Death Beacon",
        primaryLabel: "Recover Items",
        secondaryLabel: null,
        targetId: null,
      };
      return;
    }

    // 2. Alien Obelisk Tribute Terminal (Summon Guardian -> Defeat -> Ascend)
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

    // 3. Landed Supply Beacon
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

    // 4. Unconscious Dino Taming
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
            ? "Feed Mejoberry"
            : "Feed Raw Meat"
          : `Digesting (${String(Math.round(nearestKo.hungerProgress * 100))}%)`;
      this.prompt = {
        kind: "tame-dino",
        title: `Unconscious ${nearestKo.name} (${String(Math.round(nearestKo.tameProgress))}% • TE ${String(Math.round(nearestKo.tameEffectiveness))}%)`,
        primaryLabel: appetiteLabel,
        secondaryLabel: "Feed Narcotic / Narcoberry",
        targetId: nearestKo.id,
      };
      return;
    }

    // 5. Directly-aimed Rideable Tamed Dino (takes priority when looking right at your mount)
    const nearbyMount = this.findNearbyTamedMount(6.4);
    const mountSecondaryHint =
      nearbyMount && nearbyMount.saddled ? `Ride ${nearbyMount.name}` : null;
    if (nearbyMount && this.focusedDinoId === nearbyMount.id) {
      this.prompt = {
        kind: "mount-dino",
        title: `Tamed ${nearbyMount.name} (Lv ${String(nearbyMount.level)})`,
        primaryLabel: nearbyMount.saddled ? "Ride Mount" : "Needs Saddle",
        secondaryLabel: null,
        targetId: nearbyMount.id,
      };
      return;
    }

    // 6. Nearby Campfire (never hijacked by a passive following mount standing behind you!)
    const campfire = this.structures.find(
      (s) => s.kind === "campfire" && Math.hypot(s.x - this.playerX, s.z - this.playerZ) <= 4.2,
    );
    if (campfire) {
      this.prompt = {
        kind: "campfire",
        title: "Campfire",
        primaryLabel:
          this.resources.rawMeat > 0
            ? `Cook Raw Meat (${String(this.resources.rawMeat)})`
            : "Warmth Active (+14°C)",
        secondaryLabel: mountSecondaryHint,
        targetId: campfire.id,
      };
      return;
    }

    // 7. Harvestable Dinosaur Carcass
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

    // 8. Forageable Berry Bush or Beach Stone
    const aimedNode = this.findAimedNode(3.8);
    if (aimedNode && (aimedNode.kind === "berry-bush" || aimedNode.kind === "beach-stone")) {
      this.prompt = {
        kind: aimedNode.kind === "berry-bush" ? "forage-bush" : "pickup-stone",
        title: aimedNode.kind === "berry-bush" ? "Wild Berry Bush" : "Beach Stone",
        primaryLabel: aimedNode.kind === "berry-bush" ? "Forage Berries & Fiber" : "Pick Up Stone",
        secondaryLabel: mountSecondaryHint,
        targetId: aimedNode.id,
      };
      return;
    }

    // 9. Water source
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

    // 10. Storage Box
    const storageBox = this.structures.find(
      (s) => s.kind === "storage-box" && Math.hypot(s.x - this.playerX, s.z - this.playerZ) <= 4.0,
    );
    if (storageBox) {
      this.prompt = {
        kind: "storage-box",
        title: "Storage Box",
        primaryLabel: `Capacity Active (+${String(this.getStorageBoxWeightBonus())} Weight)`,
        secondaryLabel: mountSecondaryHint ?? "Demolish (50% Refund)",
        targetId: storageBox.id,
      };
      return;
    }

    // 11. Nearby Rideable Tamed Dino (when not interacting with campfire/bush/stone/water/storage)
    if (nearbyMount) {
      this.prompt = {
        kind: "mount-dino",
        title: `Tamed ${nearbyMount.name} (Lv ${String(nearbyMount.level)})`,
        primaryLabel: nearbyMount.saddled ? "Ride Mount" : "Needs Saddle",
        secondaryLabel: null,
        targetId: nearbyMount.id,
      };
      return;
    }

    // 12. Nearby Shelter Demolish Prompt
    const nearbyShelter = this.structures.find(
      (s) =>
        (s.kind === "thatch-hut" || s.kind === "wood-shelter") &&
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

    // 13. Waterskin quick sip when thirsty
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
  // Deterministic Debug & E2E Helpers (Exact Plan Contract)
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
    this.footstepAccum = 0;

    if (this.mountedDinoId !== null) {
      const mount = this.dinos.find((d) => d.id === this.mountedDinoId);
      if (mount) {
        mount.x = clamped.x;
        mount.z = clamped.z;
        mount.y = groundY;
        mount.yaw = this.playerYaw;
        this.playerY = mount.y + DINO_SPECIES_SPECS[mount.species].height * 0.65;
        this.onGround = true;
        this.wasAirborne = false;
      }
    }
    this.refreshEnvironmentAndPrompts();
  }

  setTimeMinutes(minutes: number): void {
    if (!Number.isFinite(minutes)) {
      return;
    }
    this.timeMinutes = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
    this.stepVitalsAndTemperature(0.001);
  }

  grantStarterKit(): void {
    this.level = Math.max(this.level, 5);
    this.engramPoints = Math.max(this.engramPoints, 16);
    for (const spec of ENGRAM_SPECS) {
      this.unlockedEngrams.add(spec.id);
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
    this.resources.mejoberry += 18;
    this.resources.narcoberry += 18;
    this.resources.rawMeat += 12;
    this.resources.cookedMeat += 10;
    this.resources.hide += 40;
    this.resources.narcotic += 10;
    this.invalidateResources();
    this.invalidateUnlockedEngrams();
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
      dino.x = clamped.x;
      dino.z = clamped.z;
      dino.y = sampleTerrainHeight(clamped.x, clamped.z);
      dino.yaw = options?.yaw ?? wrapAngle(this.playerYaw + Math.PI);
      dino.hp = dino.maxHp;
      dino.speed = 0;
      dino.carcassRemaining = 0;
      dino.carcassDecayTimer = 0;
      dino.bolaTimer = 0;
      dino.bolaImmunityTimer = 0;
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
      this.playerY = Math.max(sampleTerrainHeight(side.x, side.z), WATER_Y - 0.65);
      this.onGround = true;
      this.wasAirborne = false;
      this.airbornePeakY = this.playerY;
      this.inWater = isWaterAt(this.playerX, this.playerZ);
      if (dino.aiState !== "dead" && dino.hp > 0) {
        dino.aiState = dino.whistleOrder;
      }
      dino.speed = 0;
      dino.chargeTimer = 0;
      this.emit({ type: "dino-mount", mounted: false, species: dino.species });
    }
    this.refreshEnvironmentAndPrompts();
    return true;
  }

  placeStructureDirect(kind: StructureKind, x: number, z: number, yaw = 0): string {
    const clamped = computeIslandBoundaryPush(x, z);
    const id = `struct-${kind}-${String(this.nextEntityId++)}`;
    this.structures.push({
      id,
      kind,
      x: clamped.x,
      y: sampleTerrainHeight(clamped.x, clamped.z),
      z: clamped.z,
      yaw: wrapAngle(yaw),
      lit: kind === "campfire",
    });
    this.invalidateStructures();
    this.stats.structuresBuilt += 1;
    this.stepVitalsAndTemperature(0.001);
    this.refreshEnvironmentAndPrompts();
    return id;
  }

  triggerAscension(): void {
    this.resources.artifact = Math.max(this.resources.artifact, ARTIFACTS_REQUIRED);
    this.invalidateResources();
    this.mode = "ascended";
    this.activeOverlay = "none";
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
  // Immutable Snapshot Builder
  // ============================================================================

  getSnapshot(): ArkSnapshot {
    const totalScore = Math.max(
      0,
      this.stats.dinosTamed * 350 +
        this.stats.dinosDefeated * 120 +
        this.stats.structuresBuilt * 180 +
        this.stats.beaconsLooted * 250 +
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
              x: s.x,
              y: s.y,
              z: s.z,
              yaw: s.yaw,
              lit: s.lit,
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

    if (this.cachedResourcesSnapshot === null) {
      this.cachedResourcesSnapshot = { ...this.resources };
    }
    const resources = this.cachedResourcesSnapshot;

    if (this.cachedHotbarSnapshot === null) {
      this.cachedHotbarSnapshot = this.buildHotbarSnapshot();
    }
    const hotbar = this.cachedHotbarSnapshot;

    if (this.cachedUnlockedEngramsSnapshot === null) {
      this.cachedUnlockedEngramsSnapshot =
        this.unlockedEngrams.size === 0 ? EMPTY_ENGRAMS : [...this.unlockedEngrams];
    }
    const unlockedEngrams = this.cachedUnlockedEngramsSnapshot;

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
    const weight = this.computePlayerWeight();
    const maxWeight = this.getPlayerMaxWeight();

    return {
      worldRevision: this.worldRevision,
      mode: this.mode,
      activeOverlay: this.activeOverlay,
      implantTab: this.implantTab,
      implantSelection: this.implantSelection,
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
        temperatureC: this.temperatureC,
        isCold: this.temperatureC < 12,
        venomTimer: this.venomTimer,
        level: this.level,
        xp: this.xp,
        xpToNext: getXpToNextLevel(this.level),
        engramPoints: this.engramPoints,
        hasHideArmor: this.hasHideArmor,
        hasParasaurSaddle: this.hasParasaurSaddle,
        hasApexSaddle: this.hasApexSaddle,
        hasPick: this.hasPick,
        hasHatchet: this.hasHatchet,
        hasTorch: this.hasTorch,
        hasClub: this.hasClub,
        hasSlingshot: this.hasSlingshot,
        hasTranqBow: this.hasTranqBow,
        selectedSlot: this.selectedSlot,
        mountedDinoId: this.mountedDinoId,
        swingProgress: this.swingProgress,
        awakeningProgress: this.awakeningProgress,
        hurtFlash: this.hurtFlash,
        placementKind: this.placementKind,
        placementPos: this.placementPos ? { ...this.placementPos } : null,
        placementValid: this.placementValid,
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
      },
      resources,
      hotbar,
      unlockedEngrams,
      dinos,
      focusedDinoId: this.focusedDinoId,
      nodes,
      structures,
      beacons,
      projectiles,
      deathBeacon: {
        x: this.deathBeacon.x,
        y: this.deathBeacon.y,
        z: this.deathBeacon.z,
        active: this.deathBeacon.active,
      },
      prompt: { ...this.prompt },
      milestones: {
        survivedBuilt: this.hasPick && this.structures.length > 0,
        masteredBeasts: tamedCount >= 2 || hasRideableTame,
        artifactsCollected: this.resources.artifact,
        artifactsRequired: ARTIFACTS_REQUIRED,
      },
      whistleMode: this.whistleMode,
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
