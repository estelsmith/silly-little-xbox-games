import {
  getSafeStorage,
  readStorageJson,
  sanitizeMinInt,
  writeStorageJson,
  type StorageLike,
} from "../../shared/storage.ts";
import {
  ALL_BLUEPRINT_IDS,
  ALL_DINO_SPECIES,
  ALL_DINO_STATS,
  ALL_PLAYER_STATS,
  ALL_RESOURCE_IDS,
  DAY_MINUTES,
  DEATH_BEACON_DURATION_SECONDS,
  HOTBAR_SLOT_COUNT,
  INITIAL_TIME_MINUTES,
  MAX_PITCH_RAD,
  MAX_WATERSKIN_CHARGES,
  MAX_STRUCTURES,
  MAX_TAMED_DINOS,
  MIN_PITCH_RAD,
  NODE_RESPAWN_SECONDS,
  PLAYER_SPAWN,
  SAVE_STORAGE_KEY,
} from "./constants.ts";
import type {
  BlueprintId,
  CameraViewMode,
  DinoSpeciesId,
  DinoStance,
  DinoStatKey,
  PlayerStatKey,
  ResourceId,
  StegoPlateMode,
  StructureKind,
  StructureTier,
  ToolTierId,
  WeatherKind,
  WhistleOrder,
} from "./types.ts";
import {
  PLAYER_BERRY_SPOIL_SECONDS,
  PLAYER_COOKED_MEAT_SPOIL_SECONDS,
  PLAYER_RAW_MEAT_SPOIL_SECONDS,
} from "./survivalSystems.ts";
import { FIELD_JOURNALS, computeIslandBoundaryPush } from "./worldData.ts";

export interface SavedStructureRecord {
  readonly id: string;
  readonly kind: StructureKind;
  readonly tier?: StructureTier;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly lit: boolean;
  readonly doorOpen?: boolean;
  readonly fuelSeconds?: number;
  readonly pendingCharcoalFromFuel?: boolean;
  readonly inventory?: Readonly<Partial<Record<ResourceId, number>>>;
}

export interface SavedTamedDinoRecord {
  readonly id: string;
  readonly species: DinoSpeciesId;
  readonly name: string;
  readonly level: number;
  readonly colorVariant: number;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly hp: number;
  readonly stamina: number;
  readonly saddled: boolean;
  readonly whistleOrder: WhistleOrder;
  readonly stance?: DinoStance;
  readonly xp?: number;
  readonly statPoints?: number;
  readonly statLevels?: Readonly<Record<DinoStatKey, number>>;
  readonly saddleArmor?: number;
  readonly plateMode?: StegoPlateMode;
  readonly inventory?: Readonly<Partial<Record<ResourceId, number>>>;
  /** Level before the taming bonus, so release + re-tame cannot stack bonuses. */
  readonly wildLevel?: number;
}

interface SavedDeathBeaconRecord {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly dropped: Readonly<Record<ResourceId, number>>;
  readonly remainingSeconds?: number;
}

interface SavedDepletedNodeRecord {
  readonly id: string;
  readonly respawnRemaining: number;
}

export interface PrimalSaveData {
  readonly version: 1;
  readonly day: number;
  readonly timeMinutes: number;
  readonly player: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly yaw: number;
    readonly pitch: number;
    readonly hp: number;
    readonly stamina: number;
    readonly food: number;
    readonly water: number;
    readonly oxygen?: number;
    readonly torpor?: number;
    readonly cameraView?: CameraViewMode;
    readonly xpBoostTimer?: number;
    readonly level: number;
    readonly xp: number;
    readonly blueprintPoints: number;
    readonly statPoints?: number;
    readonly statLevels?: Readonly<Record<PlayerStatKey, number>>;
    readonly hasHideArmor: boolean;
    readonly hasFlakArmor?: boolean;
    readonly hasParasaurSaddle: boolean;
    readonly hasApexSaddle: boolean;
    readonly selectedSlot: number;
    readonly hasPick: boolean;
    readonly hasMetalPick?: boolean;
    readonly hasHatchet: boolean;
    readonly hasMetalHatchet?: boolean;
    readonly hasPike?: boolean;
    readonly hasTorch: boolean;
    readonly hasClub: boolean;
    readonly hasSlingshot: boolean;
    readonly hasTranqBow: boolean;
    readonly hasCrossbow?: boolean;
    readonly hasWaterskin?: boolean;
    readonly waterskinCharges?: number;
    readonly spearCount: number;
    readonly tranqArrowCount: number;
    readonly bolaCount?: number;
    readonly toolDurability?: Readonly<Partial<Record<ToolTierId, number>>>;
    readonly cookedMeatSpoilTimer?: number;
    readonly rawMeatSpoilTimer?: number;
    readonly berrySpoilTimer?: number;
  };
  readonly resources: Readonly<Record<ResourceId, number>>;
  readonly unlockedBlueprints: readonly BlueprintId[];
  readonly discoveredJournalIds?: readonly string[];
  readonly structures: readonly SavedStructureRecord[];
  readonly tamedDinos: readonly SavedTamedDinoRecord[];
  readonly lootedBeaconIds: readonly string[];
  readonly deathBeacon?: SavedDeathBeaconRecord | null;
  readonly whistleMode: WhistleOrder;
  readonly sandboxContinued: boolean;
  readonly bossDefeated?: boolean;
  /** Seconds until the Artifact Cave pedestal refills; `0` or absent means the artifact is ready. */
  readonly artifactCaveRespawn?: number;
  /** True once a T-Rex tame has granted its one-off artifact. */
  readonly rexArtifactGranted?: boolean;
  /** Depleted resource nodes and the seconds until each respawns. */
  readonly depletedNodes?: readonly SavedDepletedNodeRecord[];
  readonly weather?: WeatherKind;
  readonly stats: {
    readonly dinosTamed: number;
    readonly dinosDefeated: number;
    readonly structuresBuilt: number;
    readonly beaconsLooted: number;
    readonly deaths: number;
  };
}

const VALID_BLUEPRINTS = new Set<string>(ALL_BLUEPRINT_IDS);
const VALID_SPECIES = new Set<string>(ALL_DINO_SPECIES);
const VALID_FIELD_JOURNALS = new Set<string>(FIELD_JOURNALS.map((journal) => journal.id));
const VALID_TOOL_TIERS = new Set<string>([
  "fists",
  "stone-pick",
  "metal-pick",
  "stone-hatchet",
  "metal-hatchet",
  "wooden-spear",
  "pike",
  "wooden-club",
  "slingshot",
  "tranq-bow",
  "crossbow",
  "torch",
  "food",
  "bola",
]);
const VALID_STRUCTURE_KINDS = new Set<string>([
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
const MAX_RESOURCE_QTY = 9999;
/** Unchanged ceiling: a wild T-Rex tames at 54, and 180 then takes about 150,000 more XP. */
const MAX_TAMED_DINO_LEVEL = 180;
/** The island holds under 300 nodes; the cap only stops a corrupted save from growing the list. */
const MAX_DEPLETED_NODES = 400;
/** Matches the ids made by `generateInitialResourceNodes`, e.g. `palm-tree-12`. */
const RESOURCE_NODE_ID_PATTERN =
  /^(?:palm-tree|boulder|berry-bush|beach-stone|metal-node|silica-pearl)-\d{1,4}$/;
/** Safety ceiling for a corrupted timer; the real respawn is shorter. */
const MAX_ARTIFACT_CAVE_RESPAWN_SECONDS = 600;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clampFloat(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, value));
}

/** Like `clampFloat`, but keeps a missing or non-numeric field absent instead of inventing a value. */
function clampOptionalFloat(value: unknown, min: number, max: number): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : undefined;
}

function clampWorldXZ(
  rawX: unknown,
  rawZ: unknown,
  fallbackX: number,
  fallbackZ: number,
): { readonly x: number; readonly z: number } {
  const fx = typeof rawX === "number" && Number.isFinite(rawX) ? rawX : fallbackX;
  const fz = typeof rawZ === "number" && Number.isFinite(rawZ) ? rawZ : fallbackZ;
  const pushed = computeIslandBoundaryPush(fx, fz);
  return { x: pushed.x, z: pushed.z };
}

function createEmptyResourceRecord(): Record<ResourceId, number> {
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

function sanitizePartialInventory(raw: unknown): Readonly<Partial<Record<ResourceId, number>>> {
  const result: Partial<Record<ResourceId, number>> = {};
  if (!isRecord(raw)) {
    return result;
  }
  for (const key of ALL_RESOURCE_IDS) {
    const qty = Math.min(MAX_RESOURCE_QTY, sanitizeMinInt(raw[key], 0));
    if (qty > 0) {
      result[key] = qty;
    }
  }
  return result;
}

function sanitizeToolDurability(raw: unknown): Readonly<Partial<Record<ToolTierId, number>>> {
  const result: Partial<Record<ToolTierId, number>> = {};
  if (!isRecord(raw)) {
    return result;
  }
  for (const [key, value] of Object.entries(raw)) {
    if (VALID_TOOL_TIERS.has(key) && typeof value === "number" && Number.isFinite(value)) {
      result[key as ToolTierId] = clampFloat(value, 0, 100, 100);
    }
  }
  return result;
}

function parseStructureKind(raw: unknown): StructureKind | null {
  if (typeof raw === "string" && VALID_STRUCTURE_KINDS.has(raw)) {
    return raw as StructureKind;
  }
  return null;
}

function parseStructureTier(raw: unknown, kind: StructureKind): StructureTier {
  if (raw === "thatch" || raw === "wood" || raw === "stone") {
    return raw;
  }
  if (kind === "wood-shelter") {
    return "wood";
  }
  if (kind === "refining-forge" || kind === "smithy" || kind === "mortar-pestle") {
    return "stone";
  }
  return "thatch";
}

function parseDinoStance(raw: unknown): DinoStance {
  if (raw === "passive" || raw === "neutral" || raw === "aggressive") {
    return raw;
  }
  return "neutral";
}

function parseStegoPlateMode(raw: unknown): StegoPlateMode {
  if (raw === "hardened" || raw === "heavy" || raw === "sharpened") {
    return raw;
  }
  return "hardened";
}

function parseCameraView(raw: unknown): CameraViewMode {
  if (raw === "third-person") {
    return "third-person";
  }
  return "first-person";
}

function parseWeatherKind(raw: unknown): WeatherKind {
  if (raw === "clear" || raw === "rain" || raw === "fog") {
    return raw;
  }
  return "clear";
}

function sanitizePlayerStatLevels(raw: unknown): Readonly<Record<PlayerStatKey, number>> {
  const rec = isRecord(raw) ? raw : {};
  const result: Record<PlayerStatKey, number> = {
    health: 0,
    stamina: 0,
    oxygen: 0,
    weight: 0,
    melee: 0,
  };
  for (const key of ALL_PLAYER_STATS) {
    result[key] = Math.min(50, sanitizeMinInt(rec[key], 0));
  }
  return result;
}

function sanitizeDinoStatLevels(raw: unknown): Readonly<Record<DinoStatKey, number>> {
  const rec = isRecord(raw) ? raw : {};
  const result: Record<DinoStatKey, number> = {
    health: 0,
    stamina: 0,
    weight: 0,
    melee: 0,
  };
  for (const key of ALL_DINO_STATS) {
    result[key] = Math.min(50, sanitizeMinInt(rec[key], 0));
  }
  return result;
}

function sanitizeStructure(raw: unknown): SavedStructureRecord | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = typeof raw.id === "string" && raw.id.length > 0 ? raw.id : null;
  const kind = parseStructureKind(raw.kind);
  if (!id || !kind) {
    return null;
  }
  const pos = clampWorldXZ(raw.x, raw.z, 0, 0);
  const canBurn = kind === "campfire" || kind === "refining-forge";
  return {
    id,
    kind,
    tier: parseStructureTier(raw.tier, kind),
    x: pos.x,
    y: clampFloat(raw.y, -6, 30, 1.8),
    z: pos.z,
    yaw: clampFloat(raw.yaw, -Math.PI * 2, Math.PI * 2, 0),
    lit: canBurn ? Boolean(raw.lit) : false,
    doorOpen: kind === "doorframe" ? Boolean(raw.doorOpen) : false,
    fuelSeconds: canBurn ? clampFloat(raw.fuelSeconds, 0, 3600, 0) : 0,
    ...(canBurn && Boolean(raw.pendingCharcoalFromFuel) ? { pendingCharcoalFromFuel: true } : {}),
    inventory: sanitizePartialInventory(raw.inventory),
  };
}

function sanitizeTamedDino(raw: unknown): SavedTamedDinoRecord | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = typeof raw.id === "string" && raw.id.length > 0 ? raw.id : null;
  const species =
    typeof raw.species === "string" && VALID_SPECIES.has(raw.species)
      ? (raw.species as DinoSpeciesId)
      : null;
  const name = typeof raw.name === "string" && raw.name.length > 0 ? raw.name : null;
  if (!id || !species || !name) {
    return null;
  }
  const whistleOrder: WhistleOrder = raw.whistleOrder === "stay" ? "stay" : "follow";
  const stance = parseDinoStance(raw.stance);
  const pos = clampWorldXZ(raw.x, raw.z, PLAYER_SPAWN.x, PLAYER_SPAWN.z);
  const saddled = Boolean(raw.saddled);
  const defaultArmor = saddled ? 25 : 0;
  const level = Math.min(MAX_TAMED_DINO_LEVEL, sanitizeMinInt(raw.level, 1));
  const wildLevel = clampOptionalFloat(raw.wildLevel, 1, level);
  return {
    id,
    species,
    name,
    level,
    colorVariant: Math.min(3, sanitizeMinInt(raw.colorVariant, 0)),
    x: pos.x,
    z: pos.z,
    yaw: clampFloat(raw.yaw, -Math.PI * 2, Math.PI * 2, 0),
    hp: clampFloat(raw.hp, 1, 8000, 100),
    stamina: clampFloat(raw.stamina, 0, 1000, 100),
    saddled,
    whistleOrder,
    stance,
    xp: Math.min(999999, sanitizeMinInt(raw.xp, 0)),
    statPoints: Math.min(50, sanitizeMinInt(raw.statPoints, 0)),
    statLevels: sanitizeDinoStatLevels(raw.statLevels),
    saddleArmor: clampFloat(raw.saddleArmor, 0, 100, defaultArmor),
    plateMode: parseStegoPlateMode(raw.plateMode),
    inventory: sanitizePartialInventory(raw.inventory),
    ...(wildLevel !== undefined ? { wildLevel: Math.floor(wildLevel) } : {}),
  };
}

function sanitizeDepletedNodes(raw: readonly unknown[]): readonly SavedDepletedNodeRecord[] {
  const result: SavedDepletedNodeRecord[] = [];
  const seenNodeIds = new Set<string>();
  for (const item of raw) {
    if (result.length >= MAX_DEPLETED_NODES) {
      break;
    }
    if (
      !isRecord(item) ||
      typeof item.id !== "string" ||
      !RESOURCE_NODE_ID_PATTERN.test(item.id) ||
      seenNodeIds.has(item.id)
    ) {
      continue;
    }
    const respawnRemaining = clampOptionalFloat(item.respawnRemaining, 0, NODE_RESPAWN_SECONDS);
    if (respawnRemaining === undefined || respawnRemaining <= 0) {
      continue;
    }
    seenNodeIds.add(item.id);
    result.push({ id: item.id, respawnRemaining });
  }
  return result;
}

export function loadSavedRun(storage?: StorageLike | null): PrimalSaveData | null {
  const parsed = readStorageJson(SAVE_STORAGE_KEY, storage);
  if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.player)) {
    return null;
  }

  const rawPlayer = parsed.player;
  const rawResources = isRecord(parsed.resources) ? parsed.resources : {};
  const resources = createEmptyResourceRecord();
  for (const key of ALL_RESOURCE_IDS) {
    resources[key] = Math.min(MAX_RESOURCE_QTY, sanitizeMinInt(rawResources[key], 0));
  }

  const unlockedSet = new Set<BlueprintId>();
  if (Array.isArray(parsed.unlockedBlueprints)) {
    for (const item of parsed.unlockedBlueprints) {
      if (typeof item === "string" && VALID_BLUEPRINTS.has(item)) {
        unlockedSet.add(item as BlueprintId);
      }
    }
  }

  const discoveredJournalIds: string[] = [];
  if (Array.isArray(parsed.discoveredJournalIds)) {
    const seenJournals = new Set<string>();
    for (const item of parsed.discoveredJournalIds) {
      if (discoveredJournalIds.length >= 16) {
        break;
      }
      if (typeof item === "string" && VALID_FIELD_JOURNALS.has(item) && !seenJournals.has(item)) {
        seenJournals.add(item);
        discoveredJournalIds.push(item);
      }
    }
  }

  const structures: SavedStructureRecord[] = [];
  if (Array.isArray(parsed.structures)) {
    const seenStructureIds = new Set<string>();
    for (const rawItem of parsed.structures) {
      if (structures.length >= MAX_STRUCTURES) {
        break;
      }
      const sanitized = sanitizeStructure(rawItem);
      if (sanitized !== null && !seenStructureIds.has(sanitized.id)) {
        seenStructureIds.add(sanitized.id);
        structures.push(sanitized);
      }
    }
  }

  const tamedDinos: SavedTamedDinoRecord[] = [];
  if (Array.isArray(parsed.tamedDinos)) {
    const seenDinoIds = new Set<string>();
    for (const rawItem of parsed.tamedDinos) {
      if (tamedDinos.length >= MAX_TAMED_DINOS) {
        break;
      }
      const sanitized = sanitizeTamedDino(rawItem);
      if (sanitized !== null && !seenDinoIds.has(sanitized.id)) {
        seenDinoIds.add(sanitized.id);
        tamedDinos.push(sanitized);
      }
    }
  }

  const lootedBeaconIds: string[] = [];
  if (Array.isArray(parsed.lootedBeaconIds)) {
    const seenBeaconIds = new Set<string>();
    for (const id of parsed.lootedBeaconIds) {
      if (lootedBeaconIds.length >= 16) {
        break;
      }
      if (typeof id === "string" && id.length > 0 && !seenBeaconIds.has(id)) {
        seenBeaconIds.add(id);
        lootedBeaconIds.push(id);
      }
    }
  }

  const rawStats = isRecord(parsed.stats) ? parsed.stats : {};
  const whistleMode: WhistleOrder = parsed.whistleMode === "stay" ? "stay" : "follow";

  let deathBeacon: SavedDeathBeaconRecord | null = null;
  if (isRecord(parsed.deathBeacon) && isRecord(parsed.deathBeacon.dropped)) {
    const dropped = createEmptyResourceRecord();
    let totalDropped = 0;
    for (const key of ALL_RESOURCE_IDS) {
      const qty = Math.min(MAX_RESOURCE_QTY, sanitizeMinInt(parsed.deathBeacon.dropped[key], 0));
      dropped[key] = qty;
      totalDropped += qty;
    }
    if (totalDropped > 0) {
      const beaconPos = clampWorldXZ(
        parsed.deathBeacon.x,
        parsed.deathBeacon.z,
        PLAYER_SPAWN.x,
        PLAYER_SPAWN.z,
      );
      deathBeacon = {
        x: beaconPos.x,
        y: clampFloat(parsed.deathBeacon.y, -6, 35, 1.85),
        z: beaconPos.z,
        dropped,
        remainingSeconds: clampFloat(
          parsed.deathBeacon.remainingSeconds,
          1,
          DEATH_BEACON_DURATION_SECONDS,
          DEATH_BEACON_DURATION_SECONDS,
        ),
      };
    }
  }

  const playerPos = clampWorldXZ(rawPlayer.x, rawPlayer.z, PLAYER_SPAWN.x, PLAYER_SPAWN.z);
  const statLevels = sanitizePlayerStatLevels(rawPlayer.statLevels);
  const hasWaterskin = Boolean(rawPlayer.hasWaterskin);
  const waterskinCharges = hasWaterskin
    ? Math.min(MAX_WATERSKIN_CHARGES, sanitizeMinInt(rawPlayer.waterskinCharges, 0))
    : 0;

  const rawMeatSpoilTimer = clampOptionalFloat(
    rawPlayer.rawMeatSpoilTimer,
    0,
    PLAYER_RAW_MEAT_SPOIL_SECONDS,
  );
  const cookedMeatSpoilTimer = clampOptionalFloat(
    rawPlayer.cookedMeatSpoilTimer,
    0,
    PLAYER_COOKED_MEAT_SPOIL_SECONDS,
  );
  const berrySpoilTimer = clampOptionalFloat(
    rawPlayer.berrySpoilTimer,
    0,
    PLAYER_BERRY_SPOIL_SECONDS,
  );
  const artifactCaveRespawn = clampOptionalFloat(
    parsed.artifactCaveRespawn,
    0,
    MAX_ARTIFACT_CAVE_RESPAWN_SECONDS,
  );

  return {
    version: 1,
    day: Math.min(999, sanitizeMinInt(parsed.day, 1)),
    timeMinutes: clampFloat(parsed.timeMinutes, 0, DAY_MINUTES - 0.01, INITIAL_TIME_MINUTES),
    player: {
      x: playerPos.x,
      y: clampFloat(rawPlayer.y, -6, 45, 1.85),
      z: playerPos.z,
      yaw: clampFloat(rawPlayer.yaw, -Math.PI * 2, Math.PI * 2, 0),
      pitch: clampFloat(rawPlayer.pitch, MIN_PITCH_RAD, MAX_PITCH_RAD, 0),
      hp: clampFloat(rawPlayer.hp, 1, 1200, 100),
      stamina: clampFloat(rawPlayer.stamina, 0, 1200, 100),
      food: clampFloat(rawPlayer.food, 0, 100, 100),
      water: clampFloat(rawPlayer.water, 0, 100, 100),
      oxygen: clampFloat(rawPlayer.oxygen, 0, 1200, 100),
      torpor: clampFloat(rawPlayer.torpor, 0, 200, 0),
      cameraView: parseCameraView(rawPlayer.cameraView),
      xpBoostTimer: clampFloat(rawPlayer.xpBoostTimer, 0, 1800, 0),
      level: Math.min(50, sanitizeMinInt(rawPlayer.level, 1)),
      xp: Math.min(999999, sanitizeMinInt(rawPlayer.xp, 0)),
      blueprintPoints: Math.min(500, sanitizeMinInt(rawPlayer.blueprintPoints, 0)),
      statPoints: Math.min(50, sanitizeMinInt(rawPlayer.statPoints, 0)),
      statLevels,
      hasHideArmor: Boolean(rawPlayer.hasHideArmor),
      hasFlakArmor: Boolean(rawPlayer.hasFlakArmor),
      hasParasaurSaddle: Boolean(rawPlayer.hasParasaurSaddle),
      hasApexSaddle: Boolean(rawPlayer.hasApexSaddle),
      selectedSlot: Math.min(HOTBAR_SLOT_COUNT - 1, sanitizeMinInt(rawPlayer.selectedSlot, 0)),
      hasPick: Boolean(rawPlayer.hasPick),
      hasMetalPick: Boolean(rawPlayer.hasMetalPick),
      hasHatchet: Boolean(rawPlayer.hasHatchet),
      hasMetalHatchet: Boolean(rawPlayer.hasMetalHatchet),
      hasPike: Boolean(rawPlayer.hasPike),
      hasTorch: Boolean(rawPlayer.hasTorch),
      hasClub: Boolean(rawPlayer.hasClub),
      hasSlingshot: Boolean(rawPlayer.hasSlingshot),
      hasTranqBow: Boolean(rawPlayer.hasTranqBow),
      hasCrossbow: Boolean(rawPlayer.hasCrossbow),
      hasWaterskin,
      waterskinCharges,
      spearCount: Math.min(99, sanitizeMinInt(rawPlayer.spearCount, 0)),
      tranqArrowCount: Math.min(999, sanitizeMinInt(rawPlayer.tranqArrowCount, 0)),
      bolaCount: Math.min(99, sanitizeMinInt(rawPlayer.bolaCount, 0)),
      toolDurability: sanitizeToolDurability(rawPlayer.toolDurability),
      ...(rawMeatSpoilTimer !== undefined ? { rawMeatSpoilTimer } : {}),
      ...(cookedMeatSpoilTimer !== undefined ? { cookedMeatSpoilTimer } : {}),
      ...(berrySpoilTimer !== undefined ? { berrySpoilTimer } : {}),
    },
    resources,
    unlockedBlueprints: [...unlockedSet],
    discoveredJournalIds,
    structures,
    tamedDinos,
    lootedBeaconIds,
    ...(deathBeacon ? { deathBeacon } : {}),
    whistleMode,
    sandboxContinued: Boolean(parsed.sandboxContinued),
    bossDefeated: Boolean(parsed.bossDefeated),
    ...(artifactCaveRespawn !== undefined ? { artifactCaveRespawn } : {}),
    ...(typeof parsed.rexArtifactGranted === "boolean"
      ? { rexArtifactGranted: parsed.rexArtifactGranted }
      : {}),
    ...(Array.isArray(parsed.depletedNodes)
      ? { depletedNodes: sanitizeDepletedNodes(parsed.depletedNodes) }
      : {}),
    weather: parseWeatherKind(parsed.weather),
    stats: {
      dinosTamed: Math.min(999, sanitizeMinInt(rawStats.dinosTamed, 0)),
      dinosDefeated: Math.min(999, sanitizeMinInt(rawStats.dinosDefeated, 0)),
      structuresBuilt: Math.min(999, sanitizeMinInt(rawStats.structuresBuilt, 0)),
      beaconsLooted: Math.min(999, sanitizeMinInt(rawStats.beaconsLooted, 0)),
      deaths: Math.min(999, sanitizeMinInt(rawStats.deaths, 0)),
    },
  };
}

export function saveRun(data: PrimalSaveData, storage?: StorageLike | null): boolean {
  return writeStorageJson(SAVE_STORAGE_KEY, data, storage);
}

export function clearSavedRun(storage?: StorageLike | null): void {
  const resolved = storage === undefined ? getSafeStorage() : storage;
  if (!resolved) {
    return;
  }
  try {
    resolved.removeItem(SAVE_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors in restricted environments
  }
}

export function hasSavedRun(storage?: StorageLike | null): boolean {
  return loadSavedRun(storage) !== null;
}
