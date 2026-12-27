import {
  getSafeStorage,
  readStorageJson,
  sanitizeMinInt,
  writeStorageJson,
  type StorageLike,
} from "../../shared/storage.ts";
import {
  ALL_DINO_SPECIES,
  ALL_ENGRAM_IDS,
  ALL_PLAYER_STATS,
  ALL_RESOURCE_IDS,
  DAY_MINUTES,
  HOTBAR_SLOT_COUNT,
  INITIAL_TIME_MINUTES,
  MAX_PITCH_RAD,
  MAX_WATERSKIN_CHARGES,
  MIN_PITCH_RAD,
  PLAYER_SPAWN,
  SAVE_STORAGE_KEY,
} from "./constants.ts";
import type {
  DinoSpeciesId,
  DinoStance,
  EngramId,
  PlayerStatKey,
  ResourceId,
  StructureKind,
  WeatherKind,
  WhistleOrder,
} from "./types.ts";
import { computeIslandBoundaryPush } from "./worldData.ts";

export interface SavedStructureRecord {
  readonly id: string;
  readonly kind: StructureKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly lit: boolean;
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
}

interface SavedDeathBeaconRecord {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly dropped: Readonly<Record<ResourceId, number>>;
}

export interface ArkSaveData {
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
    readonly level: number;
    readonly xp: number;
    readonly engramPoints: number;
    readonly statPoints?: number;
    readonly statLevels?: Readonly<Record<PlayerStatKey, number>>;
    readonly hasHideArmor: boolean;
    readonly hasParasaurSaddle: boolean;
    readonly hasApexSaddle: boolean;
    readonly selectedSlot: number;
    readonly hasPick: boolean;
    readonly hasHatchet: boolean;
    readonly hasTorch: boolean;
    readonly hasClub: boolean;
    readonly hasSlingshot: boolean;
    readonly hasTranqBow: boolean;
    readonly hasWaterskin?: boolean;
    readonly waterskinCharges?: number;
    readonly spearCount: number;
    readonly tranqArrowCount: number;
    readonly bolaCount?: number;
  };
  readonly resources: Readonly<Record<ResourceId, number>>;
  readonly unlockedEngrams: readonly EngramId[];
  readonly structures: readonly SavedStructureRecord[];
  readonly tamedDinos: readonly SavedTamedDinoRecord[];
  readonly lootedBeaconIds: readonly string[];
  readonly deathBeacon?: SavedDeathBeaconRecord | null;
  readonly whistleMode: WhistleOrder;
  readonly sandboxContinued: boolean;
  readonly bossDefeated?: boolean;
  readonly weather?: WeatherKind;
  readonly stats: {
    readonly dinosTamed: number;
    readonly dinosDefeated: number;
    readonly structuresBuilt: number;
    readonly beaconsLooted: number;
    readonly deaths: number;
  };
}

const VALID_ENGRAMS = new Set<string>(ALL_ENGRAM_IDS);
const VALID_SPECIES = new Set<string>(ALL_DINO_SPECIES);
const MAX_RESOURCE_QTY = 9999;
const MAX_STRUCTURES = 48;
const MAX_TAMED_DINOS = 24;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clampFloat(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, value));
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

function parseStructureKind(raw: unknown): StructureKind | null {
  if (
    raw === "campfire" ||
    raw === "thatch-hut" ||
    raw === "storage-box" ||
    raw === "wood-shelter"
  ) {
    return raw;
  }
  return null;
}

function parseDinoStance(raw: unknown): DinoStance {
  if (raw === "passive" || raw === "neutral" || raw === "aggressive") {
    return raw;
  }
  return "neutral";
}

function parseWeatherKind(raw: unknown): WeatherKind {
  if (raw === "clear" || raw === "rain" || raw === "fog") {
    return raw;
  }
  return "clear";
}

function sanitizeStatLevels(raw: unknown): Readonly<Record<PlayerStatKey, number>> {
  const rec = isRecord(raw) ? raw : {};
  const result: Record<PlayerStatKey, number> = {
    health: 0,
    stamina: 0,
    weight: 0,
    melee: 0,
  };
  for (const key of ALL_PLAYER_STATS) {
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
  return {
    id,
    kind,
    x: pos.x,
    y: clampFloat(raw.y, -4, 30, 1.8),
    z: pos.z,
    yaw: clampFloat(raw.yaw, -Math.PI * 2, Math.PI * 2, 0),
    lit: kind === "campfire" ? Boolean(raw.lit) : false,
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
  return {
    id,
    species,
    name,
    level: Math.min(120, sanitizeMinInt(raw.level, 1)),
    colorVariant: Math.min(3, sanitizeMinInt(raw.colorVariant, 0)),
    x: pos.x,
    z: pos.z,
    yaw: clampFloat(raw.yaw, -Math.PI * 2, Math.PI * 2, 0),
    hp: clampFloat(raw.hp, 1, 5000, 100),
    stamina: clampFloat(raw.stamina, 0, 500, 100),
    saddled: Boolean(raw.saddled),
    whistleOrder,
    stance,
  };
}

export function loadSavedRun(storage?: StorageLike | null): ArkSaveData | null {
  const parsed = readStorageJson(SAVE_STORAGE_KEY, storage);
  if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.player)) {
    return null;
  }

  const rawPlayer = parsed.player;
  const rawResources = isRecord(parsed.resources) ? parsed.resources : {};
  const resources: Record<ResourceId, number> = {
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
  for (const key of ALL_RESOURCE_IDS) {
    resources[key] = Math.min(MAX_RESOURCE_QTY, sanitizeMinInt(rawResources[key], 0));
  }

  const unlockedSet = new Set<EngramId>();
  if (Array.isArray(parsed.unlockedEngrams)) {
    for (const item of parsed.unlockedEngrams) {
      if (typeof item === "string" && VALID_ENGRAMS.has(item)) {
        unlockedSet.add(item as EngramId);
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
    const dropped: Record<ResourceId, number> = {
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
        y: clampFloat(parsed.deathBeacon.y, -4, 35, 1.85),
        z: beaconPos.z,
        dropped,
      };
    }
  }

  const playerPos = clampWorldXZ(rawPlayer.x, rawPlayer.z, PLAYER_SPAWN.x, PLAYER_SPAWN.z);
  const statLevels = sanitizeStatLevels(rawPlayer.statLevels);
  const hasWaterskin = Boolean(rawPlayer.hasWaterskin);
  const waterskinCharges = hasWaterskin
    ? Math.min(MAX_WATERSKIN_CHARGES, sanitizeMinInt(rawPlayer.waterskinCharges, 0))
    : 0;

  return {
    version: 1,
    day: Math.min(999, sanitizeMinInt(parsed.day, 1)),
    timeMinutes: clampFloat(parsed.timeMinutes, 0, DAY_MINUTES - 0.01, INITIAL_TIME_MINUTES),
    player: {
      x: playerPos.x,
      y: clampFloat(rawPlayer.y, -3, 35, 1.85),
      z: playerPos.z,
      yaw: clampFloat(rawPlayer.yaw, -Math.PI * 2, Math.PI * 2, 0),
      pitch: clampFloat(rawPlayer.pitch, MIN_PITCH_RAD, MAX_PITCH_RAD, 0),
      hp: clampFloat(rawPlayer.hp, 1, 1200, 100),
      stamina: clampFloat(rawPlayer.stamina, 0, 1200, 100),
      food: clampFloat(rawPlayer.food, 0, 100, 100),
      water: clampFloat(rawPlayer.water, 0, 100, 100),
      level: Math.min(50, sanitizeMinInt(rawPlayer.level, 1)),
      xp: Math.min(999999, sanitizeMinInt(rawPlayer.xp, 0)),
      engramPoints: Math.min(500, sanitizeMinInt(rawPlayer.engramPoints, 0)),
      statPoints: Math.min(50, sanitizeMinInt(rawPlayer.statPoints, 0)),
      statLevels,
      hasHideArmor: Boolean(rawPlayer.hasHideArmor),
      hasParasaurSaddle: Boolean(rawPlayer.hasParasaurSaddle),
      hasApexSaddle: Boolean(rawPlayer.hasApexSaddle),
      selectedSlot: Math.min(HOTBAR_SLOT_COUNT - 1, sanitizeMinInt(rawPlayer.selectedSlot, 0)),
      hasPick: Boolean(rawPlayer.hasPick),
      hasHatchet: Boolean(rawPlayer.hasHatchet),
      hasTorch: Boolean(rawPlayer.hasTorch),
      hasClub: Boolean(rawPlayer.hasClub),
      hasSlingshot: Boolean(rawPlayer.hasSlingshot),
      hasTranqBow: Boolean(rawPlayer.hasTranqBow),
      hasWaterskin,
      waterskinCharges,
      spearCount: Math.min(99, sanitizeMinInt(rawPlayer.spearCount, 0)),
      tranqArrowCount: Math.min(999, sanitizeMinInt(rawPlayer.tranqArrowCount, 0)),
      bolaCount: Math.min(99, sanitizeMinInt(rawPlayer.bolaCount, 0)),
    },
    resources,
    unlockedEngrams: [...unlockedSet],
    structures,
    tamedDinos,
    lootedBeaconIds,
    ...(deathBeacon ? { deathBeacon } : {}),
    whistleMode,
    sandboxContinued: Boolean(parsed.sandboxContinued),
    bossDefeated: Boolean(parsed.bossDefeated),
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

export function saveRun(data: ArkSaveData, storage?: StorageLike | null): boolean {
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
