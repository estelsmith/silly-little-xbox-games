import {
  getSafeStorage,
  readStorageJson,
  sanitizeMinInt,
  writeStorageJson,
  type StorageLike,
} from "../../shared/storage.ts";
import { DAY_START_MINUTE, FREEZE_MINUTE, HOTBAR_SIZE } from "./constants.ts";
import type {
  BaseStrainId,
  DeadDropState,
  DealOffer,
  EffectId,
  GrowPotState,
  GrowStage,
  IngredientId,
  InventoryItem,
  ItemCategory,
  StrainDefinition,
  TimeWindowId,
} from "./types.ts";

export const STORAGE_KEY = "slxg.schedule-one.save.v1";

interface SavedCustomerRecord {
  readonly id: string;
  readonly relationship: number;
  readonly addiction: number;
  readonly unlocked: boolean;
}

export interface SaveEmpirePayload {
  readonly version: 1;
  readonly day: number;
  readonly timeMinutes: number;
  readonly cash: number;
  readonly bank: number;
  readonly xp: number;
  readonly ownsSkateboard: boolean;
  readonly sweatshopUnlocked: boolean;
  readonly selectedSlot: number;
  readonly hotbar: readonly (InventoryItem | null)[];
  readonly overflowItems?: readonly InventoryItem[];
  readonly pots: readonly GrowPotState[];
  readonly deadDrops: readonly DeadDropState[];
  readonly strains: readonly StrainDefinition[];
  readonly customers: readonly SavedCustomerRecord[];
  readonly deals?: readonly DealOffer[];
}

const VALID_BASE_STRAINS = new Set<BaseStrainId>([
  "og-kush",
  "sour-diesel",
  "green-crack",
  "granddaddy-purple",
]);

const VALID_INGREDIENTS = new Set<IngredientId>([
  "cuke",
  "donut",
  "banana",
  "energy-drink",
  "mouth-wash",
  "chili",
  "battery",
  "turbo-pill",
]);

const VALID_EFFECTS = new Set<EffectId>([
  "calming",
  "refreshing",
  "energizing",
  "sedating",
  "calorie-dense",
  "gingeritis",
  "anti-gravity",
  "balding",
  "spicy",
  "bright-eyed",
  "glowing",
  "cyclopean",
  "explosive",
]);

const VALID_ITEM_CATEGORIES = new Set<ItemCategory>([
  "tool",
  "soil",
  "seed",
  "ingredient",
  "packaging",
  "bud",
  "packaged",
  "skateboard",
]);

const VALID_GROW_STAGES = new Set<GrowStage>([
  "empty",
  "soiled",
  "seedling",
  "sprout",
  "vegetative",
  "mature",
]);

const VALID_TIME_WINDOWS = new Set<TimeWindowId>(["morning", "afternoon", "evening", "late-night"]);
const VALID_DEAL_STATUSES = new Set<DealOffer["status"]>([
  "pending",
  "accepted",
  "completed",
  "declined",
  "expired",
]);

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const MAX_ITEM_QUANTITY = 999;
const MAX_CURRENCY_OR_XP = 9_999_999;
const MAX_SAVED_PRICE = 99_999;
const MAX_OVERFLOW_ITEMS = 64;
const MAX_SAVED_STRAINS = 64;
const MAX_SAVED_DEALS = 32;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clampFloat(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, value));
}

function sanitizeHexColor(raw: unknown, fallback: string): string {
  return typeof raw === "string" && HEX_COLOR_RE.test(raw) ? raw : fallback;
}

function sanitizeInventoryItem(raw: unknown): InventoryItem | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = typeof raw.id === "string" && raw.id.length > 0 ? raw.id : null;
  const category =
    typeof raw.category === "string" && VALID_ITEM_CATEGORIES.has(raw.category as ItemCategory)
      ? (raw.category as ItemCategory)
      : null;
  const name = typeof raw.name === "string" && raw.name.length > 0 ? raw.name : null;
  const shortLabel =
    typeof raw.shortLabel === "string" && raw.shortLabel.length > 0 ? raw.shortLabel : null;
  const colorHex = sanitizeHexColor(raw.colorHex, "#94a3b8");
  const quantity = Math.min(MAX_ITEM_QUANTITY, sanitizeMinInt(raw.quantity, 0));

  if (!id || !category || !name || !shortLabel || quantity <= 0) {
    return null;
  }

  const strainId =
    typeof raw.strainId === "string" && raw.strainId.length > 0 ? raw.strainId : undefined;
  const baseStrainId =
    typeof raw.baseStrainId === "string" && VALID_BASE_STRAINS.has(raw.baseStrainId as BaseStrainId)
      ? (raw.baseStrainId as BaseStrainId)
      : undefined;
  const ingredientId =
    typeof raw.ingredientId === "string" && VALID_INGREDIENTS.has(raw.ingredientId as IngredientId)
      ? (raw.ingredientId as IngredientId)
      : undefined;
  const packageType =
    raw.packageType === "baggie" || raw.packageType === "jar" ? raw.packageType : undefined;
  const unitsPerPack =
    typeof raw.unitsPerPack === "number" && Number.isFinite(raw.unitsPerPack)
      ? Math.min(50, Math.max(1, Math.floor(raw.unitsPerPack)))
      : undefined;

  return {
    id,
    category,
    name,
    shortLabel,
    quantity,
    colorHex,
    ...(strainId !== undefined ? { strainId } : {}),
    ...(baseStrainId !== undefined ? { baseStrainId } : {}),
    ...(ingredientId !== undefined ? { ingredientId } : {}),
    ...(packageType !== undefined ? { packageType } : {}),
    ...(unitsPerPack !== undefined ? { unitsPerPack } : {}),
  };
}

function sanitizeStrain(raw: unknown): StrainDefinition | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = typeof raw.id === "string" && raw.id.length > 0 ? raw.id : null;
  const name = typeof raw.name === "string" && raw.name.length > 0 ? raw.name : null;
  const baseStrainId =
    typeof raw.baseStrainId === "string" && VALID_BASE_STRAINS.has(raw.baseStrainId as BaseStrainId)
      ? (raw.baseStrainId as BaseStrainId)
      : null;
  if (!id || !name || !baseStrainId) {
    return null;
  }

  const effects = Array.isArray(raw.effects)
    ? raw.effects.filter(
        (e): e is EffectId => typeof e === "string" && VALID_EFFECTS.has(e as EffectId),
      )
    : [];
  const ingredientsUsed = Array.isArray(raw.ingredientsUsed)
    ? raw.ingredientsUsed.filter(
        (i): i is IngredientId => typeof i === "string" && VALID_INGREDIENTS.has(i as IngredientId),
      )
    : [];

  const fairPrice = Math.min(MAX_SAVED_PRICE, sanitizeMinInt(raw.fairPrice, 10));
  const askingPrice = Math.min(MAX_SAVED_PRICE, sanitizeMinInt(raw.askingPrice, 5));
  const listed = Boolean(raw.listed);
  const colorHex = sanitizeHexColor(raw.colorHex, "#4ade80");
  const discoveredDay = Math.min(MAX_CURRENCY_OR_XP, sanitizeMinInt(raw.discoveredDay, 1));

  return {
    id,
    name,
    baseStrainId,
    effects: effects.length > 0 ? effects.slice(0, 4) : ["calming"],
    ingredientsUsed: ingredientsUsed.slice(0, 4),
    fairPrice,
    askingPrice,
    listed,
    colorHex,
    discoveredDay,
  };
}

function sanitizePot(raw: unknown): GrowPotState | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = typeof raw.id === "string" && raw.id.length > 0 ? raw.id : null;
  const location = raw.location === "motel" || raw.location === "sweatshop" ? raw.location : null;
  const stage =
    typeof raw.stage === "string" && VALID_GROW_STAGES.has(raw.stage as GrowStage)
      ? (raw.stage as GrowStage)
      : null;
  if (!id || !location || !stage) {
    return null;
  }
  const rawBaseStrainId =
    typeof raw.baseStrainId === "string" && VALID_BASE_STRAINS.has(raw.baseStrainId as BaseStrainId)
      ? (raw.baseStrainId as BaseStrainId)
      : null;
  const isPlanted = stage !== "empty" && stage !== "soiled";
  const baseStrainId = isPlanted ? (rawBaseStrainId ?? "og-kush") : null;
  const rawGrowth = clampFloat(raw.growthProgress, 0, 1, 0);
  const rawWater = clampFloat(raw.waterLevel, 0, 1, 0);
  const rawSoilUses = Math.min(3, sanitizeMinInt(raw.soilUsesLeft, 0));

  let growthProgress = rawGrowth;
  let waterLevel = rawWater;
  let soilUsesLeft: number;

  if (stage === "empty") {
    growthProgress = 0;
    waterLevel = 0;
    soilUsesLeft = 0;
  } else if (stage === "soiled") {
    growthProgress = 0;
    soilUsesLeft = Math.max(1, rawSoilUses);
  } else if (stage === "mature") {
    growthProgress = 1;
    soilUsesLeft = Math.max(1, rawSoilUses);
  } else {
    soilUsesLeft = Math.max(1, rawSoilUses);
  }

  return {
    id,
    location,
    x: clampFloat(raw.x, -60, 60, 0),
    y: clampFloat(raw.y, 0, 10, 0.12),
    z: clampFloat(raw.z, -60, 60, 0),
    unlocked: Boolean(raw.unlocked),
    stage,
    baseStrainId,
    growthProgress,
    waterLevel,
    soilUsesLeft,
  };
}

function sanitizeDeadDrop(raw: unknown): DeadDropState | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = typeof raw.id === "string" && raw.id.length > 0 ? raw.id : null;
  const name = typeof raw.name === "string" && raw.name.length > 0 ? raw.name : null;
  if (!id || !name) {
    return null;
  }

  const pendingSeeds: Partial<Record<BaseStrainId, number>> = {};
  if (isRecord(raw.pendingSeeds)) {
    for (const key of VALID_BASE_STRAINS) {
      const qty = Math.min(MAX_ITEM_QUANTITY, sanitizeMinInt(raw.pendingSeeds[key], 0));
      if (qty > 0) {
        pendingSeeds[key] = qty;
      }
    }
  }

  return {
    id,
    name,
    x: clampFloat(raw.x, -60, 60, 0),
    y: clampFloat(raw.y, 0, 10, 0),
    z: clampFloat(raw.z, -60, 60, 0),
    pendingSeeds,
    readyInSec: clampFloat(raw.readyInSec, 0, 300, 0),
    hasLoot: Boolean(raw.hasLoot),
  };
}

function sanitizeCustomerRecord(raw: unknown): SavedCustomerRecord | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = typeof raw.id === "string" && raw.id.length > 0 ? raw.id : null;
  if (!id) {
    return null;
  }
  return {
    id,
    relationship: Math.min(100, sanitizeMinInt(raw.relationship, 0)),
    addiction: Math.min(100, sanitizeMinInt(raw.addiction, 0)),
    unlocked: Boolean(raw.unlocked),
  };
}

function sanitizeDealOffer(raw: unknown): DealOffer | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = typeof raw.id === "string" && raw.id.length > 0 ? raw.id : null;
  const customerId =
    typeof raw.customerId === "string" && raw.customerId.length > 0 ? raw.customerId : null;
  const strainId =
    typeof raw.strainId === "string" && raw.strainId.length > 0 ? raw.strainId : null;
  const strainName =
    typeof raw.strainName === "string" && raw.strainName.length > 0 ? raw.strainName : null;
  const meetupSpotId =
    typeof raw.meetupSpotId === "string" && raw.meetupSpotId.length > 0 ? raw.meetupSpotId : null;
  const status =
    typeof raw.status === "string" && VALID_DEAL_STATUSES.has(raw.status as DealOffer["status"])
      ? (raw.status as DealOffer["status"])
      : null;
  if (!id || !customerId || !strainId || !strainName || !meetupSpotId || !status) {
    return null;
  }
  const windowId =
    typeof raw.windowId === "string" && VALID_TIME_WINDOWS.has(raw.windowId as TimeWindowId)
      ? (raw.windowId as TimeWindowId)
      : "morning";
  const quantity = Math.min(5, sanitizeMinInt(raw.quantity, 1));
  const offeredPrice = Math.min(MAX_SAVED_PRICE, sanitizeMinInt(raw.offeredPrice, 10));
  const counterPrice = Math.min(MAX_SAVED_PRICE, sanitizeMinInt(raw.counterPrice, 10));
  const counterQuantity = Math.min(5, sanitizeMinInt(raw.counterQuantity, 1));
  return {
    id,
    customerId,
    strainId,
    strainName,
    quantity,
    offeredPrice,
    counterPrice,
    counterQuantity,
    windowId,
    status,
    meetupSpotId,
    meetupX: clampFloat(raw.meetupX, -60, 60, 0),
    meetupZ: clampFloat(raw.meetupZ, -60, 60, 0),
    createdMinute: clampFloat(raw.createdMinute, DAY_START_MINUTE, FREEZE_MINUTE, DAY_START_MINUTE),
  };
}

export function saveEmpireState(
  storage: StorageLike | null | undefined,
  payload: SaveEmpirePayload,
): boolean {
  return writeStorageJson(STORAGE_KEY, payload, storage);
}

export function loadEmpireState(storage?: StorageLike | null): SaveEmpirePayload | null {
  const parsed = readStorageJson(STORAGE_KEY, storage);
  if (!isRecord(parsed) || parsed.version !== 1) {
    return null;
  }

  const hotbarRaw = Array.isArray(parsed.hotbar) ? parsed.hotbar : [];
  const hotbar: (InventoryItem | null)[] = Array.from({ length: HOTBAR_SIZE }, (_, i) =>
    sanitizeInventoryItem(hotbarRaw[i]),
  );

  const overflowItems = Array.isArray(parsed.overflowItems)
    ? parsed.overflowItems
        .map(sanitizeInventoryItem)
        .filter((item): item is InventoryItem => item !== null)
        .slice(0, MAX_OVERFLOW_ITEMS)
    : undefined;

  const pots = Array.isArray(parsed.pots)
    ? parsed.pots
        .map(sanitizePot)
        .filter((p): p is GrowPotState => p !== null)
        .slice(0, 16)
    : [];

  const deadDrops = Array.isArray(parsed.deadDrops)
    ? parsed.deadDrops
        .map(sanitizeDeadDrop)
        .filter((d): d is DeadDropState => d !== null)
        .slice(0, 16)
    : [];

  const strains = Array.isArray(parsed.strains)
    ? parsed.strains
        .map(sanitizeStrain)
        .filter((s): s is StrainDefinition => s !== null)
        .slice(0, MAX_SAVED_STRAINS)
    : [];

  const customers = Array.isArray(parsed.customers)
    ? parsed.customers
        .map(sanitizeCustomerRecord)
        .filter((c): c is SavedCustomerRecord => c !== null)
        .slice(0, 32)
    : [];

  const deals = Array.isArray(parsed.deals)
    ? parsed.deals
        .map(sanitizeDealOffer)
        .filter((d): d is DealOffer => d !== null)
        .slice(0, MAX_SAVED_DEALS)
    : undefined;

  if (strains.length === 0) {
    return null;
  }

  return {
    version: 1,
    day: Math.min(MAX_CURRENCY_OR_XP, sanitizeMinInt(parsed.day, 1)),
    timeMinutes: clampFloat(parsed.timeMinutes, DAY_START_MINUTE, FREEZE_MINUTE, DAY_START_MINUTE),
    cash: Math.min(MAX_CURRENCY_OR_XP, sanitizeMinInt(parsed.cash, 0)),
    bank: Math.min(MAX_CURRENCY_OR_XP, sanitizeMinInt(parsed.bank, 0)),
    xp: Math.min(MAX_CURRENCY_OR_XP, sanitizeMinInt(parsed.xp, 0)),
    ownsSkateboard: Boolean(parsed.ownsSkateboard),
    sweatshopUnlocked: Boolean(parsed.sweatshopUnlocked),
    selectedSlot: Math.min(HOTBAR_SIZE - 1, sanitizeMinInt(parsed.selectedSlot, 0)),
    hotbar,
    ...(overflowItems !== undefined ? { overflowItems } : {}),
    pots,
    deadDrops,
    strains,
    customers,
    ...(deals !== undefined ? { deals } : {}),
  };
}

export function hasSavedEmpire(storage?: StorageLike | null): boolean {
  return loadEmpireState(storage) !== null;
}

export function clearEmpireState(storage?: StorageLike | null): void {
  const resolved = storage === undefined ? getSafeStorage() : storage;
  if (!resolved) {
    return;
  }
  try {
    resolved.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage removal errors in restricted environments
  }
}
