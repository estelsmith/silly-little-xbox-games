import type { StorageLike } from "../../shared/storage.ts";
import {
  ALL_RESOURCE_IDS,
  ARTIFACTS_REQUIRED,
  CRAFT_RECIPES,
  DAY_MINUTES,
  DINO_SPECIES_SPECS,
  ENGRAM_SPECS,
  HOTBAR_SLOT_COUNT,
  INITIAL_TIME_MINUTES,
  MAX_PITCH_RAD,
  MIN_PITCH_RAD,
  MINUTES_PER_REAL_SECOND,
  NODE_RESPAWN_SECONDS,
  OBELISK_POS,
  PLAYER_EYE_HEIGHT,
  PLAYER_SPAWN,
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
  ContextPromptSnapshot,
  CraftRecipeId,
  DinoAiState,
  DinoSnapshot,
  DinoSpeciesId,
  EngramId,
  GameMode,
  HotbarSlotSnapshot,
  ImplantTab,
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

const GRAVITY = 24;
const WALK_SPEED = 5.4;
const SPRINT_SPEED = 8.8;
const SWIM_SPEED = 3.6;
const JUMP_IMPULSE = 8.4;
const PLAYER_MAX_HP = 100;
const PLAYER_MAX_STAMINA = 100;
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
const MAX_PROJECTILES = 32;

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
  private readonly scratchCollisionPos = { x: 0, z: 0 };
  private worldRevision = 1;
  private mode: GameMode = "title";
  private activeOverlay: ActiveOverlay = "none";
  private implantTab: ImplantTab = "craft";
  private implantSelection = 0;

  private day = 1;
  private timeMinutes = INITIAL_TIME_MINUTES;

  private playerX: number = PLAYER_SPAWN.x;
  private playerY = 0;
  private playerZ: number = PLAYER_SPAWN.z;
  private playerVy = 0;
  private playerYaw = 0;
  private playerPitch = 0;
  private onGround = true;
  private inWater = false;
  private sheltered = false;
  private nearFire = false;
  private sprinting = false;

  private hp = PLAYER_MAX_HP;
  private stamina = PLAYER_MAX_STAMINA;
  private food = PLAYER_MAX_FOOD;
  private water = PLAYER_MAX_WATER;
  private temperatureC = 24;
  private venomTimer = 0;

  private level = 1;
  private xp = 0;
  private engramPoints = INITIAL_ENGRAM_POINTS;

  private hasHideArmor = false;
  private hasParasaurSaddle = false;
  private hasApexSaddle = false;
  private hasPick = false;
  private hasHatchet = false;
  private hasTorch = false;
  private hasClub = false;
  private hasSlingshot = false;
  private hasTranqBow = false;
  private spearCount = 0;
  private tranqArrowCount = 0;

  private selectedSlot = 0;
  private mountedDinoId: string | null = null;
  private swingProgress = 0;
  private attackCooldown = 0;
  private awakeningProgress = 1;
  private hurtFlash = 0;

  private placementKind: StructureKind | null = null;
  private placementPos: Vec3State | null = null;
  private placementValid = false;

  private resources: Record<ResourceId, number> = createEmptyResources();
  private unlockedEngrams = new Set<EngramId>();
  private dinos: MutableDino[] = [];
  private nodes: MutableNode[] = [];
  private structures: MutableStructure[] = [];
  private beacons: MutableBeacon[] = [];
  private projectiles: MutableProjectile[] = [];
  private lootedBeaconIds = new Set<string>();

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

  private pushProjectile(proj: MutableProjectile): void {
    if (this.projectiles.length >= MAX_PROJECTILES) {
      this.projectiles.shift();
    }
    this.projectiles.push(proj);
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

    this.playerX = PLAYER_SPAWN.x;
    this.playerZ = PLAYER_SPAWN.z;
    this.playerY = sampleTerrainHeight(this.playerX, this.playerZ);
    this.playerVy = 0;
    this.playerYaw = 0;
    this.playerPitch = 0;
    this.onGround = true;
    this.inWater = false;
    this.sheltered = false;
    this.nearFire = false;
    this.sprinting = false;

    this.hp = PLAYER_MAX_HP;
    this.stamina = PLAYER_MAX_STAMINA;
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
    this.spearCount = 0;
    this.tranqArrowCount = 0;

    this.selectedSlot = 0;
    this.mountedDinoId = null;
    this.swingProgress = 0;
    this.attackCooldown = 0;
    this.awakeningProgress = targetMode === "playing" ? 1 : 0;
    this.hurtFlash = 0;
    this.placementKind = null;
    this.placementPos = null;
    this.placementValid = false;

    this.resources = createEmptyResources();
    this.unlockedEngrams.clear();
    this.structures = [];
    this.beacons = [];
    this.projectiles = [];
    this.lootedBeaconIds.clear();
    this.deathBeacon = {
      x: 0,
      y: 0,
      z: 0,
      active: false,
      dropped: createEmptyResources(),
    };
    this.whistleMode = "follow";
    this.toast = null;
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
    this.cachedNodeSnapshots = null;

    this.dinos = generateInitialDinos().map((spec) => this.createDinoFromSpawn(spec));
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
  }): MutableDino {
    const def = DINO_SPECIES_SPECS[spec.species];
    const levelScale = 1 + (spec.level - 1) * 0.04;
    const maxHp = Math.round(def.baseHp * levelScale);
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
    };
  }

  // ============================================================================
  // Lifecycle, Save / Load & Overlays
  // ============================================================================

  startNewRun(): void {
    this.resetWorldState("playing");
    this.showToast(
      "You awaken on The Island. Punch a palm or pick stones to survive!",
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

    this.playerX = saved.player.x;
    this.playerZ = saved.player.z;
    this.playerY = Math.max(
      saved.player.y,
      sampleTerrainHeight(this.playerX, this.playerZ),
      WATER_Y - 0.65,
    );
    this.playerYaw = saved.player.yaw;
    this.playerPitch = saved.player.pitch;
    this.hp = clamp(saved.player.hp, 1, PLAYER_MAX_HP);
    this.stamina = clamp(saved.player.stamina, 0, PLAYER_MAX_STAMINA);
    this.food = clamp(saved.player.food, 0, PLAYER_MAX_FOOD);
    this.water = clamp(saved.player.water, 0, PLAYER_MAX_WATER);
    this.level = saved.player.level;
    this.xp = saved.player.xp;
    this.engramPoints = saved.player.engramPoints;
    this.hasHideArmor = saved.player.hasHideArmor;
    this.hasParasaurSaddle = saved.player.hasParasaurSaddle;
    this.hasApexSaddle = saved.player.hasApexSaddle;
    this.selectedSlot = saved.player.selectedSlot;
    this.hasPick = saved.player.hasPick;
    this.hasHatchet = saved.player.hasHatchet;
    this.hasTorch = saved.player.hasTorch;
    this.hasClub = saved.player.hasClub;
    this.hasSlingshot = saved.player.hasSlingshot;
    this.hasTranqBow = saved.player.hasTranqBow;
    this.spearCount = saved.player.spearCount;
    this.tranqArrowCount = saved.player.tranqArrowCount;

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

    this.refreshEnvironmentAndPrompts();
    this.showToast("Island progress restored.", "info", 3.0);
    return true;
  }

  private applySavedDino(dino: MutableDino, saved: SavedTamedDinoRecord): void {
    const spec = DINO_SPECIES_SPECS[dino.species];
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
    dino.aiState = saved.whistleOrder;
  }

  private computeSafeRespawnPoint(): {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  } {
    const bed = [...this.structures].reverse().find((s) => s.kind === "thatch-hut");
    const rawX = bed ? bed.x + Math.sin(bed.yaw) * 3.2 : PLAYER_SPAWN.x;
    const rawZ = bed ? bed.z + Math.cos(bed.yaw) * 3.2 : PLAYER_SPAWN.z;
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
        hp: isDeadSave ? PLAYER_MAX_HP : Math.max(1, this.hp),
        stamina: isDeadSave ? PLAYER_MAX_STAMINA : this.stamina,
        food: isDeadSave ? PLAYER_MAX_FOOD : this.food,
        water: isDeadSave ? PLAYER_MAX_WATER : this.water,
        level: this.level,
        xp: this.xp,
        engramPoints: this.engramPoints,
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
        spearCount: this.spearCount,
        tranqArrowCount: this.tranqArrowCount,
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
  // Progression, Engrams, Crafting & Placement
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
      this.hp = Math.min(PLAYER_MAX_HP, this.hp + 25);
      this.stamina = PLAYER_MAX_STAMINA;
      leveled = true;
    }
    if (leveled) {
      this.awakeningProgress = 0.75;
      this.emit({ type: "level-up", level: this.level });
      this.showToast(
        `Level Up! Survivor Lv ${String(this.level)} (+${String(EP_PER_LEVEL)} Engram Points)`,
        "level",
        3.8,
      );
      this.saveToStorage();
    }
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
    for (const [key, qty] of Object.entries(costs) as [ResourceId, number | undefined][]) {
      if (qty !== undefined) {
        this.resources[key] = Math.max(0, this.resources[key] - qty);
      }
    }
  }

  private refundCosts(costs: Readonly<Partial<Record<ResourceId, number>>>): void {
    for (const [key, qty] of Object.entries(costs) as [ResourceId, number | undefined][]) {
      if (qty !== undefined) {
        this.resources[key] += qty;
      }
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

    if (recipeId === "campfire" || recipeId === "thatch-hut") {
      if (this.placementKind !== null) {
        this.cancelPlacement();
      }
      this.deductCosts(recipe.costs);
      this.placementKind = recipeId;
      this.activeOverlay = "none";
      this.refreshEnvironmentAndPrompts();
      this.showToast(`Placing ${recipe.label} — Press Attack to place, Cancel to refund.`, "info");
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
      case "wooden-spear":
        this.spearCount += 3;
        this.selectedSlot = 2;
        break;
      case "wooden-club":
        this.hasClub = true;
        this.selectedSlot = 3;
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
    this.showToast("Placement cancelled (materials refunded).", "info", 2.2);
    this.refreshEnvironmentAndPrompts();
  }

  private updatePlacementPreview(): void {
    if (!this.placementKind) {
      this.placementPos = null;
      this.placementValid = false;
      return;
    }
    const dist = this.placementKind === "campfire" ? 4.2 : 6.2;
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
      yaw: wrapAngle(this.playerYaw + Math.PI),
      lit: kind === "campfire",
    });
    this.stats.structuresBuilt += 1;
    this.placementKind = null;
    this.placementPos = null;
    this.placementValid = false;
    this.awardXp(kind === "thatch-hut" ? 45 : 30);
    this.emit({ type: "place-structure", kind });
    this.showToast(
      kind === "thatch-hut" ? "Thatch Hut built! Respawn bed registered." : "Campfire lit!",
      "gain",
    );
    this.saveToStorage();
    this.refreshEnvironmentAndPrompts();
    return true;
  }

  // ============================================================================
  // Hotbar, Commands & Respawn
  // ============================================================================

  selectHotbarSlot(index: number): void {
    const idx = Number.isFinite(index) ? Math.trunc(index) : 0;
    const normalized = ((idx % HOTBAR_SLOT_COUNT) + HOTBAR_SLOT_COUNT) % HOTBAR_SLOT_COUNT;
    this.selectedSlot = normalized;
  }

  getActiveTool(): ToolTierId {
    switch (this.selectedSlot) {
      case 0:
        return this.hasPick ? "stone-pick" : "fists";
      case 1:
        return this.hasHatchet ? "stone-hatchet" : "fists";
      case 2:
        return this.spearCount > 0 ? "wooden-spear" : "fists";
      case 3:
        if (this.hasTranqBow) {
          return "tranq-bow";
        }
        if (this.hasSlingshot) {
          return "slingshot";
        }
        return this.hasClub ? "wooden-club" : "fists";
      case 4:
        return this.hasTorch ? "torch" : "fists";
      case 5:
        return this.resources.cookedMeat + this.resources.mejoberry > 0 ? "food" : "fists";
      default:
        return "fists";
    }
  }

  private buildHotbarSnapshot(): readonly HotbarSlotSnapshot[] {
    const foodCount = this.resources.cookedMeat + this.resources.mejoberry;
    let knockoutItem: ToolTierId = "wooden-club";
    let knockoutLabel = "Club";
    let knockoutUnlocked = this.hasClub;
    let knockoutCount: number | null = null;
    if (this.hasTranqBow) {
      knockoutItem = "tranq-bow";
      knockoutLabel = "Tranq Bow";
      knockoutUnlocked = true;
      knockoutCount = this.tranqArrowCount;
    } else if (this.hasSlingshot) {
      knockoutItem = "slingshot";
      knockoutLabel = "Slingshot";
      knockoutUnlocked = true;
      knockoutCount = this.resources.stone;
    }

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
        itemId: knockoutItem,
        label: knockoutLabel,
        unlocked: knockoutUnlocked,
        count: knockoutCount,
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
        unlocked: foodCount > 0,
        count: foodCount,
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
    const bed = [...this.structures].reverse().find((s) => s.kind === "thatch-hut");
    const safePoint = this.computeSafeRespawnPoint();
    this.playerX = safePoint.x;
    this.playerZ = safePoint.z;
    this.playerY = safePoint.y;
    this.playerVy = 0;
    this.playerYaw = 0;
    this.playerPitch = 0;
    this.onGround = true;
    this.hp = PLAYER_MAX_HP;
    this.stamina = PLAYER_MAX_STAMINA;
    this.food = PLAYER_MAX_FOOD;
    this.water = PLAYER_MAX_WATER;
    this.venomTimer = 0;
    this.hurtFlash = 0;
    this.mountedDinoId = null;
    this.projectiles.length = 0;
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
        ? "Respawned at your Thatch Hut! Follow the green Death Beacon."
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

    // Decay transient visual timers
    this.awakeningProgress = Math.max(0, this.awakeningProgress - safeDt * 0.65);
    this.hurtFlash = Math.max(0, this.hurtFlash - safeDt * 2.2);
    this.attackCooldown = Math.max(0, this.attackCooldown - safeDt);
    if (this.swingProgress > 0) {
      this.swingProgress = Math.max(0, this.swingProgress - safeDt / ATTACK_SWING_DURATION);
    }

    // Hotbar & whistle commands
    if (Number.isFinite(input.hotbarDelta) && input.hotbarDelta !== 0) {
      this.selectHotbarSlot(this.selectedSlot + Math.sign(input.hotbarDelta));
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

    // Update environment (shelter, campfire, temperature, vitals)
    const stillPlaying = this.stepVitalsAndTemperature(safeDt);

    // Handle player actions (placement, primary attack/harvest/eat, secondary aim/throw/special, interact, mount/narcotic)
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

    // 3. Placed campfires (Thatch Huts remain open-doorway enterable for shelter)
    for (const st of this.structures) {
      if (st.kind === "campfire") {
        pushOutFromObstacle(pos, st.x, st.z, CAMPFIRE_COLLIDER_RADIUS, entityRadius);
      }
    }

    return computeIslandBoundaryPush(pos.x, pos.z);
  }

  private stepFootMovement(dt: number, input: SimInputFrame): void {
    const rawMoveY = Number.isFinite(input.moveY) ? input.moveY : 0;
    const rawMoveX = Number.isFinite(input.moveX) ? input.moveX : 0;
    const forwardInput = clamp(-rawMoveY, -1, 1, 0);
    const strafeInput = clamp(rawMoveX, -1, 1, 0);
    const inputMag = Math.hypot(forwardInput, strafeInput);
    const normForward = inputMag > 1 ? forwardInput / inputMag : forwardInput;
    const normStrafe = inputMag > 1 ? strafeInput / inputMag : strafeInput;

    const wantsSprint = input.sprint && inputMag > 0.15 && this.stamina > 4 && !this.inWater;
    this.sprinting = wantsSprint;

    const moveSpeed = this.inWater ? SWIM_SPEED : wantsSprint ? SPRINT_SPEED : WALK_SPEED;
    const sinY = Math.sin(this.playerYaw);
    const cosY = Math.cos(this.playerYaw);
    const dx = (sinY * normForward + cosY * normStrafe) * moveSpeed * dt;
    const dz = (cosY * normForward - sinY * normStrafe) * moveSpeed * dt;

    const nextPos = this.resolveObstacleCollisions(
      this.playerX + dx,
      this.playerZ + dz,
      PLAYER_COLLIDER_RADIUS,
    );
    this.playerX = nextPos.x;
    this.playerZ = nextPos.z;

    if (wantsSprint) {
      this.stamina = Math.max(0, this.stamina - 18 * dt);
    } else {
      const regen = inputMag > 0.1 ? 14 : 22;
      this.stamina = Math.min(PLAYER_MAX_STAMINA, this.stamina + regen * dt);
    }

    const groundY = sampleTerrainHeight(this.playerX, this.playerZ);
    const floorY = Math.max(groundY, WATER_Y - 0.65);

    if (input.jumpPressed && this.onGround && this.stamina >= 10) {
      this.playerVy = JUMP_IMPULSE;
      this.onGround = false;
      this.stamina = Math.max(0, this.stamina - 12);
    }

    if (!this.onGround || this.playerY > floorY + 0.01) {
      this.playerVy -= GRAVITY * dt;
      this.playerY += this.playerVy * dt;
      if (this.playerY <= floorY) {
        this.playerY = floorY;
        this.playerVy = 0;
        this.onGround = true;
      }
    } else {
      this.playerY = floorY;
      this.playerVy = 0;
      this.onGround = true;
    }

    this.inWater = groundY < WATER_Y - 0.05;
  }

  private stepMountedMovement(dt: number, input: SimInputFrame): void {
    const mount = this.dinos.find((d) => d.id === this.mountedDinoId && d.aiState !== "dead");
    if (!mount) {
      this.mountedDinoId = null;
      this.stepFootMovement(dt, input);
      return;
    }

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

    // Charge impact damage on wild dinos
    if (charging) {
      for (const target of this.dinos) {
        if (target.id === mount.id || target.tamed || target.aiState === "dead") {
          continue;
        }
        const dist = Math.hypot(target.x - mount.x, target.z - mount.z);
        if (dist <= spec.radius + DINO_SPECIES_SPECS[target.species].radius + 1.8) {
          this.damageDino(target, spec.attackDamage * 1.4, 24, true);
          mount.chargeTimer = 0;
          break;
        }
      }
    }

    // Sync player onto mount back
    this.playerX = mount.x;
    this.playerY = mount.y + spec.height * 0.65;
    this.playerZ = mount.z;
    this.onGround = mount.y <= floorY + 0.05;
    this.inWater = groundY < WATER_Y - 0.05;
    this.stamina = Math.min(PLAYER_MAX_STAMINA, this.stamina + 16 * dt);
  }

  private stepVitalsAndTemperature(dt: number): boolean {
    this.nearFire = this.structures.some(
      (s) =>
        s.kind === "campfire" && s.lit && Math.hypot(s.x - this.playerX, s.z - this.playerZ) <= 9,
    );
    this.sheltered = this.structures.some(
      (s) => s.kind === "thatch-hut" && Math.hypot(s.x - this.playerX, s.z - this.playerZ) <= 5.5,
    );

    // Smooth sinusoidal 24h ambient temperature curve: 26°C at 13:00 (780m), 7°C at 01:00 (60m)
    const phaseRad = ((this.timeMinutes - 780) / DAY_MINUTES) * Math.PI * 2;
    let temp = 16.5 + 9.5 * Math.cos(phaseRad);
    temp -= Math.max(0, this.playerY - 4) * 0.35;
    if (this.nearFire || (this.selectedSlot === 4 && this.hasTorch)) {
      temp += 14;
    }
    if (this.sheltered) {
      temp += 8;
    }
    if (this.hasHideArmor) {
      temp += 4;
    }
    this.temperatureC = Math.round(temp * 10) / 10;

    const isCold = this.temperatureC < 12;
    const foodDrain = (this.sprinting || isCold ? 0.36 : 0.18) * dt;
    const waterDrain = (this.sprinting ? 0.42 : 0.24) * dt;
    this.food = Math.max(0, this.food - foodDrain);
    this.water = Math.max(0, this.water - waterDrain);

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
      this.applyPlayerDamage(-hpDelta, this.venomTimer > 0, false);
    } else if (hpDelta > 0) {
      this.hp = Math.min(PLAYER_MAX_HP, this.hp + hpDelta);
    }
    return this.mode === "playing";
  }

  private applyPlayerDamage(rawAmount: number, venom: boolean, playSound = true): void {
    if (this.mode !== "playing") {
      return;
    }
    const mult = this.hasHideArmor ? 0.65 : 1.0;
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
    this.projectiles.length = 0;

    // Refund any pending unplaced structure so materials are never permanently destroyed on death
    if (this.placementKind !== null) {
      const pendingRecipe = CRAFT_RECIPES.find((r) => r.id === this.placementKind);
      if (pendingRecipe) {
        this.refundCosts(pendingRecipe.costs);
      }
      this.placementKind = null;
      this.placementPos = null;
      this.placementValid = false;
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
    for (const key of ALL_RESOURCE_IDS) {
      if (key === "artifact") {
        continue;
      }
      const qty = Math.floor(this.resources[key] * 0.5);
      if (qty > 0) {
        this.resources[key] -= qty;
        dropped[key] += qty;
        droppedCount += qty;
      }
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

    // Mount / Feed Narcotic (Y / Q)
    if (input.mountOrNarcoticPressed) {
      this.handleMountOrNarcotic();
    }

    // Primary attack / harvest / shoot / eat
    if ((input.primaryPressed || input.primaryHeld) && this.attackCooldown <= 0) {
      this.handlePrimaryUse(input.primaryPressed);
    }

    // Secondary action: throw Wooden Spear
    if (input.secondaryPressed && this.attackCooldown <= 0) {
      const tool = this.getActiveTool();
      if (tool === "wooden-spear" && this.spearCount > 0) {
        this.firePlayerProjectile("spear", 30, 56, 8);
        this.spearCount -= 1;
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

    if (tool === "slingshot") {
      if (!isPress) {
        return;
      }
      if (this.resources.stone <= 0) {
        this.showToast("Out of Stones for Slingshot!", "warn", 2.0);
        return;
      }
      this.resources.stone -= 1;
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

    // Check melee hit against wild dinos first (tamed companions never body-block player swings)
    const meleeRange = tool === "wooden-spear" ? 4.4 : 3.4;
    const hitDino = this.findAimedDino(meleeRange, 0.72, true);
    if (hitDino) {
      const { damage, torpor } = this.getMeleeStats(tool);
      this.damageDino(hitDino, damage, torpor, true);
      return;
    }

    // Check melee harvest against resource nodes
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

  private eatFoodRation(): void {
    if (this.resources.cookedMeat > 0) {
      this.resources.cookedMeat -= 1;
      this.food = Math.min(PLAYER_MAX_FOOD, this.food + 45);
      this.hp = Math.min(PLAYER_MAX_HP, this.hp + 20);
      this.attackCooldown = 0.45;
      this.emit({ type: "eat-food" });
      this.showToast("Ate Cooked Meat (+45 Food, +20 HP)", "gain", 2.0);
    } else if (this.resources.mejoberry > 0) {
      this.resources.mejoberry -= 1;
      this.food = Math.min(PLAYER_MAX_FOOD, this.food + 12);
      this.water = Math.min(PLAYER_MAX_WATER, this.water + 4);
      this.attackCooldown = 0.32;
      this.emit({ type: "eat-food" });
      this.showToast("Ate Mejoberry (+12 Food, +4 Water)", "gain", 1.8);
    }
  }

  private harvestNode(node: MutableNode, tool: ToolTierId): void {
    const damage = tool === "fists" ? 18 : 26;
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
        this.resources.thatch += 3;
        this.resources.wood += 1;
        this.applyPlayerDamage(2, false, false);
        if (!this.isPlayingMode()) {
          this.emit({ type: "harvest-hit", kind: node.kind, depleted });
          return;
        }
        this.hurtFlash = Math.max(this.hurtFlash, 0.25);
        this.emit({ type: "punch-bruise" });
        this.showToast("+3 Thatch, +1 Wood (Bruised knuckles -2 HP!)", "gain", 2.0);
      } else if (tool === "stone-hatchet") {
        this.resources.wood += 4;
        this.resources.thatch += 2;
        this.showToast("+4 Wood, +2 Thatch", "gain", 1.8);
      } else {
        this.resources.thatch += 5;
        this.resources.wood += 2;
        this.showToast("+5 Thatch, +2 Wood", "gain", 1.8);
      }
      this.awardXp(6);
    } else if (node.kind === "boulder") {
      if (tool === "stone-hatchet") {
        this.resources.stone += 4;
        this.resources.flint += 1;
        this.showToast("+4 Stone, +1 Flint", "gain", 1.8);
      } else if (tool === "stone-pick") {
        this.resources.flint += 4;
        this.resources.stone += 2;
        this.showToast("+4 Flint, +2 Stone", "gain", 1.8);
      } else {
        this.resources.stone += 2;
        this.resources.flint += 1;
        this.showToast("+2 Stone, +1 Flint", "gain", 1.8);
      }
      this.awardXp(7);
    } else if (node.kind === "berry-bush") {
      this.resources.fiber += 4;
      this.resources.mejoberry += 2;
      this.resources.narcoberry += 2;
      this.showToast("+4 Fiber, +2 Mejoberry, +2 Narcoberry", "gain", 1.8);
      this.awardXp(5);
    } else {
      this.resources.stone += 2;
      this.resources.flint += 1;
      this.showToast("+2 Stone, +1 Flint", "gain", 1.8);
      this.awardXp(4);
    }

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
    const upwardArc = kind === "tranq-arrow" ? 0.6 : 1.25;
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
      this.deathBeacon.active = false;
      this.deathBeacon.dropped = createEmptyResources();
      this.emit({ type: "beacon-loot" });
      this.showToast("Recovered all items from your Death Beacon!", "gain", 3.0);
      return;
    }

    if (p.kind === "obelisk") {
      if (this.resources.artifact >= ARTIFACTS_REQUIRED) {
        this.triggerAscension();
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
        this.awardXp(10);
        this.emit({ type: "craft-item", recipe: "cook-meat" });
        this.showToast("Roasted 1 Cooked Meat over the Campfire!", "gain", 2.2);
      } else {
        this.showToast("Campfire crackling warmly. Bring Raw Meat to cook.", "info", 2.2);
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
      this.emit({ type: "drink-water" });
      this.showToast("Drank fresh water (Water 100%)", "gain", 2.2);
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
        dino.torpor = Math.min(dino.maxTorpor, dino.torpor + dino.maxTorpor * 0.48);
        dino.feedCooldown = 0.6;
        this.emit({ type: "dino-feed", narcotic: true });
        this.showToast(`Fed Narcotic to ${dino.name} (Torpor boosted!)`, "info", 2.2);
      } else if (this.resources.narcoberry > 0) {
        this.resources.narcoberry -= 1;
        dino.torpor = Math.min(dino.maxTorpor, dino.torpor + dino.maxTorpor * 0.2);
        dino.feedCooldown = 0.5;
        this.emit({ type: "dino-feed", narcotic: true });
        this.showToast(`Fed Narcoberry to ${dino.name} (+20% Torpor)`, "info", 2.0);
      } else {
        this.showToast("Need Narcoberries or Narcotic to keep dino asleep!", "warn", 2.2);
      }
      return;
    }

    // Feeding taming food
    let gain: number;
    if (spec.diet === "herbivore") {
      if (this.resources.mejoberry <= 0) {
        this.showToast("Gather Mejoberries from bushes to tame herbivores!", "warn", 2.4);
        return;
      }
      this.resources.mejoberry -= 1;
      gain = spec.tamePerFeed;
    } else {
      if (this.resources.cookedMeat > 0) {
        this.resources.cookedMeat -= 1;
        gain = spec.tamePerFeed * 1.15;
      } else if (this.resources.rawMeat > 0) {
        this.resources.rawMeat -= 1;
        gain = spec.tamePerFeed;
      } else {
        this.showToast("Hunt for Raw or Cooked Meat to tame carnivores!", "warn", 2.4);
        return;
      }
    }

    dino.feedCooldown = 0.65;
    dino.tameProgress = Math.min(100, dino.tameProgress + gain);
    this.emit({ type: "dino-feed", narcotic: false });

    if (dino.tameProgress >= 100) {
      this.completeDinoTame(dino);
    } else {
      this.showToast(`Taming ${dino.name}: ${String(Math.round(dino.tameProgress))}%`, "tame", 2.0);
    }
  }

  private completeDinoTame(dino: MutableDino): void {
    const spec = DINO_SPECIES_SPECS[dino.species];
    dino.tamed = true;
    dino.tameProgress = 100;
    dino.torpor = 0;
    dino.hp = dino.maxHp;
    dino.stamina = dino.maxStamina;
    dino.saddled = this.hasSaddleFor(dino.species);
    dino.whistleOrder = this.whistleMode;
    dino.aiState = this.whistleMode;
    this.stats.dinosTamed += 1;

    if (dino.species === "trex" && this.resources.artifact < ARTIFACTS_REQUIRED) {
      this.resources.artifact += 1;
      this.showToast("Tamed the Apex T-Rex! Claimed an Island Artifact!", "tame", 4.2);
    } else {
      this.showToast(`Tamed ${dino.name} (Lv ${String(dino.level)})!`, "tame", 3.6);
    }

    this.awardXp(spec.xpOnTame);
    this.emit({ type: "dino-tamed", species: dino.species });
    this.saveToStorage();
  }

  private lootSupplyBeacon(beacon: MutableBeacon): void {
    beacon.looted = true;
    this.lootedBeaconIds.add(beacon.id);
    this.stats.beaconsLooted += 1;

    if (beacon.tier === "green") {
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
    }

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
    mount.yaw = this.playerYaw;
    mount.attackCooldown = spec.attackCooldown * 0.85;
    mount.attackTimer = 0.45;
    this.emit({ type: "dino-roar", species: mount.species, intense: false });

    const reach = spec.attackRange + 2.2;
    const fx = Math.sin(mount.yaw);
    const fz = Math.cos(mount.yaw);

    // Damage wild dinos in front cone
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
          this.damageDino(target, spec.attackDamage, 10, true);
        }
      }
    }

    // Harvest closest resource node in front of mount (Trike/T-Rex smash berries & wood!)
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
      this.harvestNode(bestNode, "stone-hatchet");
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
          const postHitState = this.damageDino(target, 22, 16, true);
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
    this.beaconSpawnTimer -= dt;
    let activeCount = 0;
    for (const b of this.beacons) {
      if (!b.looted) {
        activeCount += 1;
      }
    }
    if (this.beaconSpawnTimer <= 0 && activeCount < 1) {
      const nextPad =
        SUPPLY_BEACON_PADS.find((pad) => !this.lootedBeaconIds.has(pad.id)) ??
        (this.resources.artifact < ARTIFACTS_REQUIRED ? SUPPLY_BEACON_PADS[0] : undefined);
      if (nextPad) {
        const groundY = sampleTerrainHeight(nextPad.x, nextPad.z);
        const existingIdx = this.beacons.findIndex((b) => b.id === nextPad.id);
        const beacon: MutableBeacon = {
          id: nextPad.id,
          tier: nextPad.tier,
          x: nextPad.x,
          z: nextPad.z,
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
        this.emit({ type: "beacon-descend", tier: nextPad.tier });
        this.showToast(`A ${nextPad.tier.toUpperCase()} Supply Beacon is descending!`, "info", 3.4);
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
    }
  }

  private stepProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const proj = this.projectiles[i];
      if (!proj) {
        continue;
      }
      proj.age += dt;
      proj.vy -= (proj.kind === "venom" ? 8.5 : 14) * dt;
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
            this.damageDino(dino, proj.damage, proj.torporDamage, true);
            remove = true;
            break;
          }
        }
      } else if (!remove && !proj.fromPlayer) {
        const horiz = Math.hypot(proj.x - this.playerX, proj.z - this.playerZ);
        if (horiz <= 1.25 && Math.abs(proj.y - (this.playerY + 1.0)) <= 1.5) {
          this.venomTimer = Math.max(this.venomTimer, 4.5);
          this.applyPlayerDamage(proj.damage, true, true);
          remove = true;
        }
      }

      if (remove) {
        this.projectiles.splice(i, 1);
      }
    }
  }

  private damageDino(
    dino: MutableDino,
    damage: number,
    torporDamage: number,
    fromPlayer: boolean,
  ): DinoAiState {
    if (dino.aiState === "dead") {
      return dino.aiState;
    }
    const spec = DINO_SPECIES_SPECS[dino.species];
    dino.hp = Math.max(0, dino.hp - damage);

    if (dino.hp <= 0) {
      dino.aiState = "dead";
      dino.speed = 0;
      dino.respawnTimer = 90;
      if (this.mountedDinoId === dino.id) {
        this.dismountDino();
      }
      if (fromPlayer && !dino.tamed) {
        const meatGain = Math.max(2, Math.round(spec.baseHp / 35));
        const hideGain = Math.max(2, Math.round(spec.baseHp / 45));
        this.resources.rawMeat += meatGain;
        this.resources.hide += hideGain;
        this.stats.dinosDefeated += 1;
        this.awardXp(spec.xpOnKill);
        if (dino.species === "trex" && this.resources.artifact < ARTIFACTS_REQUIRED) {
          this.resources.artifact += 1;
          this.showToast(
            `Defeated Apex T-Rex! +${String(meatGain)} Raw Meat, +${String(hideGain)} Hide & +1 Artifact!`,
            "gain",
            4.0,
          );
        } else {
          this.showToast(
            `Defeated ${dino.name}! +${String(meatGain)} Raw Meat, +${String(hideGain)} Hide`,
            "gain",
            2.6,
          );
        }
      }
      this.emit({ type: "dino-hit", species: dino.species, torporHit: false });
      return dino.aiState;
    }

    // Apply torpor if wild
    if (!dino.tamed && torporDamage > 0 && dino.aiState !== "unconscious") {
      dino.torpor = Math.min(dino.maxTorpor, dino.torpor + torporDamage);
      if (dino.torpor >= dino.maxTorpor) {
        dino.aiState = "unconscious";
        dino.speed = 0;
        dino.attackTimer = 0;
        this.emit({ type: "dino-ko", species: dino.species });
        this.showToast(
          `${dino.name} knocked unconscious! Feed ${spec.diet === "herbivore" ? "Mejoberries" : "Meat"} to tame!`,
          "tame",
          3.8,
        );
        return dino.aiState;
      }
    }

    this.emit({ type: "dino-hit", species: dino.species, torporHit: torporDamage >= 25 });

    // React to being struck
    if (!dino.tamed && dino.aiState !== "unconscious") {
      if (spec.temperament === "docile" || spec.temperament === "skittish") {
        dino.aiState = "flee";
        dino.aggroTimer = 6.5;
      } else {
        dino.aiState = "chase";
        dino.aggroTimer = 14;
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

      if (dino.aiState === "dead") {
        if (!dino.tamed) {
          dino.respawnTimer -= dt;
          if (dino.respawnTimer <= 0) {
            dino.x = dino.homeX;
            dino.z = dino.homeZ;
            dino.y = sampleTerrainHeight(dino.x, dino.z);
            dino.hp = dino.maxHp;
            dino.torpor = 0;
            dino.tameProgress = 0;
            dino.aiState = "idle";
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
        dino.torpor = Math.max(0, dino.torpor - spec.torporDecayPerSec * dt);
        if (dino.torpor <= 0) {
          dino.aiState = "wander";
          dino.tameProgress = Math.max(0, dino.tameProgress * 0.5);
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

    // Defend player against nearby hostile chasing wild dinos (Stay dinos hold post & only bite in melee reach)
    let threat: MutableDino | null = null;
    let bestDist = dino.whistleOrder === "stay" ? spec.attackRange + 2.2 : 16;
    for (const other of this.dinos) {
      if (!other.tamed && (other.aiState === "chase" || other.aiState === "attack")) {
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
          this.damageDino(threat, spec.attackDamage, 0, true);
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

    // Chasing / Attacking
    if (dino.aiState === "chase" || dino.aiState === "attack") {
      if (distToPlayer > Math.max(spec.aggroRange * 1.9, 34) && dino.aggroTimer <= 0) {
        dino.aiState = "wander";
        dino.speed = 0;
        return;
      }

      // Dilophosaur mid-range venom spit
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
          damage: 9,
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
          if (mountedMount) {
            this.damageDino(mountedMount, spec.attackDamage * 0.7, 0, false);
          } else {
            this.applyPlayerDamage(spec.attackDamage, false, true);
          }
        }
      } else {
        dino.aiState = "chase";
        this.moveDinoToward(dino, this.playerX, this.playerZ, spec.runSpeed * 0.86, dt);
      }
      return;
    }

    // Idle / Wander around home territory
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
    const dx = targetX - dino.x;
    const dz = targetZ - dino.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.05) {
      dino.speed = 0;
      return;
    }
    const desiredYaw = Math.atan2(dx, dz);
    dino.yaw = lerpAngle(dino.yaw, desiredYaw, 6 * dt);
    const stepDist = Math.min(dist, speed * dt);
    const next = computeIslandBoundaryPush(
      dino.x + (dx / dist) * stepDist,
      dino.z + (dz / dist) * stepDist,
    );
    const nextTerrainY = sampleTerrainHeight(next.x, next.z);
    // Keep wild dinos out of deep ocean so fleeing targets never become unreachable offshore
    if (!dino.tamed && nextTerrainY < -0.45 && sampleTerrainHeight(dino.x, dino.z) >= -0.45) {
      const inward = computeIslandBoundaryPush(dino.x * 0.96, dino.z * 0.96);
      dino.x = inward.x;
      dino.z = inward.z;
      dino.yaw = lerpAngle(dino.yaw, Math.atan2(-dino.x, -dino.z), 8 * dt);
    } else {
      dino.x = next.x;
      dino.z = next.z;
    }
    const spec = DINO_SPECIES_SPECS[dino.species];
    dino.y = Math.max(sampleTerrainHeight(dino.x, dino.z), WATER_Y - spec.height * 0.4);
    dino.speed = speed;
  }

  // ============================================================================
  // Targeting, Focus Bracket & Context Prompts
  // ============================================================================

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

  private findAimedNode(maxRange: number): MutableNode | null {
    const fx = Math.sin(this.playerYaw);
    const fz = Math.cos(this.playerYaw);
    let best: MutableNode | null = null;
    let bestDist = Infinity;

    for (const node of this.nodes) {
      if (node.depleted) {
        continue;
      }
      const dx = node.x - this.playerX;
      const dz = node.z - this.playerZ;
      const dist = Math.hypot(dx, dz);
      if (dist > maxRange) {
        continue;
      }
      const dot = dist > 0.05 ? (dx * fx + dz * fz) / dist : 1;
      if (dot >= 0.42 && dist < bestDist) {
        bestDist = dist;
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
    this.focusedDinoId = this.findAimedDino(24, 0.84)?.id ?? null;

    if (this.placementKind !== null) {
      this.updatePlacementPreview();
      this.prompt = {
        kind: "placement",
        title: this.placementKind === "campfire" ? "Place Campfire" : "Place Thatch Hut",
        primaryLabel: this.placementValid ? "Place Structure" : "Invalid Slope / Ground",
        secondaryLabel: "Cancel (Refund)",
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

    // 2. Alien Obelisk Tribute Terminal
    if (Math.hypot(OBELISK_POS.x - this.playerX, OBELISK_POS.z - this.playerZ) <= 8.5) {
      this.prompt = {
        kind: "obelisk",
        title: "Alien Obelisk Terminal",
        primaryLabel:
          this.resources.artifact >= ARTIFACTS_REQUIRED
            ? "Activate Ascension"
            : `Tribute Artifacts (${String(this.resources.artifact)}/${String(ARTIFACTS_REQUIRED)})`,
        secondaryLabel: null,
        targetId: null,
      };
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
      this.prompt = {
        kind: "tame-dino",
        title: `Unconscious ${nearestKo.name} (${String(Math.round(nearestKo.tameProgress))}%)`,
        primaryLabel: spec.diet === "herbivore" ? "Feed Mejoberry" : "Feed Meat",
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

    // 7. Forageable Berry Bush or Beach Stone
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

    // 8. Water source
    if (isWaterAt(this.playerX, this.playerZ) || this.playerY < 0.35) {
      this.prompt = {
        kind: "drink-water",
        title: "Fresh Water",
        primaryLabel: "Drink Water",
        secondaryLabel: mountSecondaryHint,
        targetId: null,
      };
      return;
    }

    // 9. Nearby Rideable Tamed Dino (when not interacting with campfire/bush/stone/water)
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
    this.playerY = y !== null && Number.isFinite(y) ? y : sampleTerrainHeight(clamped.x, clamped.z);
    this.playerVy = 0;
    this.playerYaw = wrapAngle(yaw);
    this.playerPitch = clamp(pitch, MIN_PITCH_RAD, MAX_PITCH_RAD, 0);
    this.onGround = true;

    if (this.mountedDinoId !== null) {
      const mount = this.dinos.find((d) => d.id === this.mountedDinoId);
      if (mount) {
        mount.x = clamped.x;
        mount.z = clamped.z;
        mount.y = sampleTerrainHeight(clamped.x, clamped.z);
        mount.yaw = this.playerYaw;
        this.playerY = mount.y + DINO_SPECIES_SPECS[mount.species].height * 0.65;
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
    this.hasHideArmor = true;
    this.hasParasaurSaddle = true;
    this.hasApexSaddle = true;
    this.spearCount = Math.max(this.spearCount, 5);
    this.tranqArrowCount = Math.max(this.tranqArrowCount, 18);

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
        ? this.dinos.find((d) => d.species === species && !d.tamed && d.id !== this.mountedDinoId)
        : this.dinos.find((d) => d.species === species && d.id !== this.mountedDinoId);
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
    const dino = this.dinos.find((d) => d.id === dinoId && d.aiState !== "dead");
    if (!dino) {
      return false;
    }
    if (this.mountedDinoId === dino.id) {
      this.dismountDino();
    }
    dino.tamed = false;
    dino.torpor = dino.maxTorpor;
    dino.aiState = "unconscious";
    dino.speed = 0;
    this.emit({ type: "dino-ko", species: dino.species });
    this.refreshEnvironmentAndPrompts();
    return true;
  }

  tameDino(dinoId: string): boolean {
    const dino = this.dinos.find((d) => d.id === dinoId && d.aiState !== "dead");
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
    this.stats.structuresBuilt += 1;
    this.stepVitalsAndTemperature(0.001);
    this.refreshEnvironmentAndPrompts();
    return id;
  }

  triggerAscension(): void {
    this.resources.artifact = Math.max(this.resources.artifact, ARTIFACTS_REQUIRED);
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

  clearToast(): void {
    this.toast = null;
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
        this.resources.artifact * 500 -
        this.stats.deaths * 100,
    );
    const rank: "S" | "A" | "B" | "C" =
      totalScore >= 3200 ? "S" : totalScore >= 2200 ? "A" : totalScore >= 1300 ? "B" : "C";

    const dinos: DinoSnapshot[] = this.dinos.map((d) => {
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
      };
    });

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

    const structures: StructureSnapshot[] = this.structures.map((s) => ({
      id: s.id,
      kind: s.kind,
      x: s.x,
      y: s.y,
      z: s.z,
      yaw: s.yaw,
      lit: s.lit,
    }));

    const beacons: SupplyBeaconSnapshot[] = this.beacons.map((b) => ({
      id: b.id,
      tier: b.tier,
      x: b.x,
      z: b.z,
      groundY: b.groundY,
      currentY: b.currentY,
      landed: b.landed,
      looted: b.looted,
    }));

    const projectiles: ProjectileSnapshot[] = this.projectiles.map((p) => ({
      id: p.id,
      kind: p.kind,
      x: p.x,
      y: p.y,
      z: p.z,
      vx: p.vx,
      vy: p.vy,
      vz: p.vz,
    }));

    let tamedCount = 0;
    let hasRideableTame = false;
    let inCombat = false;
    for (const d of this.dinos) {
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
    }
    const nearObelisk =
      Math.hypot(OBELISK_POS.x - this.playerX, OBELISK_POS.z - this.playerZ) <= 28;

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
        maxHp: PLAYER_MAX_HP,
        stamina: this.stamina,
        maxStamina: PLAYER_MAX_STAMINA,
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
      },
      resources: { ...this.resources },
      hotbar: this.buildHotbarSnapshot(),
      unlockedEngrams: [...this.unlockedEngrams],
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
    };
  }
}
