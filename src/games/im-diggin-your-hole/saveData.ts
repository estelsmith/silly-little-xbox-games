import { isFiniteNumber } from "../../shared/gameMath.ts";
import { getSafeStorage, writeStorageJson, type StorageLike } from "../../shared/storage.ts";
import { GRID_X, GRID_Y, GRID_Z, MAX_PLACED_LAMPS, SHOVEL_TIERS } from "./config.ts";
import type { PlacedLamp, RunStats } from "./simulation.ts";

export const SAVE_STORAGE_KEY = "silly-xbox-games:im-diggin-your-hole:save:v1";
const SAVE_VERSION = 1;

export type SaveStorage = StorageLike;

interface SavedLootEntry {
  readonly uid: string;
  readonly revealed: boolean;
  readonly collected: boolean;
}

interface SavedPipeEntry {
  readonly id: string;
  readonly revealed: boolean;
  readonly triggered: boolean;
}

export interface DigSaveData {
  readonly version: typeof SAVE_VERSION;
  readonly savedAtIso: string;
  readonly seed: number;
  readonly densityRleBase64: string;
  readonly player: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly yaw: number;
    readonly pitch: number;
  };
  readonly economy: {
    readonly cash: number;
    readonly battery: number;
    readonly shovelTierIdx: number;
    readonly batteryTierIdx: number;
    readonly backpackTierIdx: number;
    readonly jetpackTierIdx: number;
    readonly lamps: number;
    readonly dynamite: number;
    readonly headlampOwned: boolean;
    readonly headlampEnabled: boolean;
    readonly vaultUnlocked: boolean;
  };
  readonly backpackIds: readonly string[];
  readonly lootState: readonly SavedLootEntry[];
  readonly pipeState: readonly SavedPipeEntry[];
  readonly placedLamps: readonly PlacedLamp[];
  readonly stats: RunStats;
}

export interface SaveSummary {
  readonly savedAtIso: string;
  readonly depth: number;
  readonly maxDepth: number;
  readonly cash: number;
  readonly shovelName: string;
  readonly treasuresCollected: number;
}

export function getBrowserStorage(): SaveStorage | null {
  return getSafeStorage();
}

export function encodeRleBytes(bytes: Uint8Array): string {
  const rle = new Uint8Array(bytes.length * 2);
  let writeLen = 0;
  let i = 0;
  while (i < bytes.length) {
    const val = bytes[i] ?? 0;
    let count = 1;
    while (i + count < bytes.length && count < 255 && bytes[i + count] === val) {
      count += 1;
    }
    rle[writeLen] = count;
    rle[writeLen + 1] = val;
    writeLen += 2;
    i += count;
  }

  // Convert byte array to base64 in chunks to avoid call-stack limits
  let binary = "";
  const chunkSize = 8192;
  for (let offset = 0; offset < writeLen; offset += chunkSize) {
    const end = Math.min(writeLen, offset + chunkSize);
    let chunk = "";
    for (let j = offset; j < end; j += 1) {
      chunk += String.fromCharCode(rle[j] ?? 0);
    }
    binary += chunk;
  }
  return btoa(binary);
}

/**
 * Validates a base64 RLE stream without allocating or filling the full decoded
 * `Uint8Array` (avoiding 37.8 KB throwaway buffers on save validation / menu summaries).
 */
export function isValidRleStream(encoded: string, expectedLength: number): boolean {
  try {
    const binary = atob(encoded);
    if (binary.length % 2 !== 0) {
      return false;
    }
    let totalCount = 0;
    for (let i = 0; i < binary.length; i += 2) {
      const count = binary.charCodeAt(i);
      if (count <= 0) {
        return false;
      }
      totalCount += count;
      if (totalCount > expectedLength) {
        return false;
      }
    }
    return totalCount === expectedLength;
  } catch {
    return false;
  }
}

export function decodeRleBytes(encoded: string, expectedLength: number): Uint8Array | null {
  try {
    const binary = atob(encoded);
    if (binary.length % 2 !== 0) {
      return null;
    }
    const out = new Uint8Array(expectedLength);
    let writeIdx = 0;
    for (let i = 0; i < binary.length; i += 2) {
      const count = binary.charCodeAt(i);
      const val = binary.charCodeAt(i + 1);
      if (count <= 0 || writeIdx + count > expectedLength) {
        return null;
      }
      out.fill(val, writeIdx, writeIdx + count);
      writeIdx += count;
    }
    return writeIdx === expectedLength ? out : null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isFiniteVec3(
  value: unknown,
): value is { readonly x: number; readonly y: number; readonly z: number } {
  return (
    isRecord(value) &&
    isFiniteNumber(value["x"]) &&
    isFiniteNumber(value["y"]) &&
    isFiniteNumber(value["z"])
  );
}

export function parseDigSaveData(raw: string): DigSaveData | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed["version"] !== SAVE_VERSION) {
      return null;
    }
    if (
      typeof parsed["savedAtIso"] !== "string" ||
      !isFiniteNumber(parsed["seed"]) ||
      typeof parsed["densityRleBase64"] !== "string"
    ) {
      return null;
    }
    if (!isValidRleStream(parsed["densityRleBase64"], GRID_X * GRID_Y * GRID_Z)) {
      return null;
    }
    const player = parsed["player"];
    const economy = parsed["economy"];
    const stats = parsed["stats"];
    if (!isRecord(player) || !isRecord(economy) || !isRecord(stats)) {
      return null;
    }
    if (
      !isFiniteNumber(player["x"]) ||
      !isFiniteNumber(player["y"]) ||
      !isFiniteNumber(player["z"]) ||
      !isFiniteNumber(player["yaw"]) ||
      !isFiniteNumber(player["pitch"])
    ) {
      return null;
    }
    if (
      !isFiniteNumber(economy["cash"]) ||
      !isFiniteNumber(economy["battery"]) ||
      !isFiniteNumber(economy["shovelTierIdx"]) ||
      !isFiniteNumber(economy["batteryTierIdx"]) ||
      !isFiniteNumber(economy["backpackTierIdx"]) ||
      !isFiniteNumber(economy["jetpackTierIdx"]) ||
      !isFiniteNumber(economy["lamps"]) ||
      !isFiniteNumber(economy["dynamite"]) ||
      (economy["headlampOwned"] !== undefined && typeof economy["headlampOwned"] !== "boolean") ||
      typeof economy["headlampEnabled"] !== "boolean" ||
      typeof economy["vaultUnlocked"] !== "boolean"
    ) {
      return null;
    }
    if (
      !isFiniteNumber(stats["maxDepth"]) ||
      !isFiniteNumber(stats["totalCashEarned"]) ||
      !isFiniteNumber(stats["totalDirtDug"]) ||
      !isFiniteNumber(stats["treasuresCollected"]) ||
      !isFiniteNumber(stats["pipesNicked"]) ||
      !isFiniteNumber(stats["elapsedSec"])
    ) {
      return null;
    }

    const rawBackpack = parsed["backpackIds"];
    const rawLoot = parsed["lootState"];
    const rawPipes = parsed["pipeState"];
    const rawLamps = parsed["placedLamps"];
    if (
      !Array.isArray(rawBackpack) ||
      !Array.isArray(rawLoot) ||
      !Array.isArray(rawPipes) ||
      !Array.isArray(rawLamps)
    ) {
      return null;
    }

    const backpackIds: string[] = [];
    for (const id of rawBackpack) {
      if (typeof id !== "string") return null;
      backpackIds.push(id);
    }

    const lootState: SavedLootEntry[] = [];
    for (const entry of rawLoot) {
      if (
        !isRecord(entry) ||
        typeof entry["uid"] !== "string" ||
        typeof entry["revealed"] !== "boolean" ||
        typeof entry["collected"] !== "boolean"
      ) {
        return null;
      }
      lootState.push({
        uid: entry["uid"],
        revealed: entry["revealed"],
        collected: entry["collected"],
      });
    }

    const pipeState: SavedPipeEntry[] = [];
    for (const entry of rawPipes) {
      if (
        !isRecord(entry) ||
        typeof entry["id"] !== "string" ||
        typeof entry["revealed"] !== "boolean" ||
        typeof entry["triggered"] !== "boolean"
      ) {
        return null;
      }
      pipeState.push({
        id: entry["id"],
        revealed: entry["revealed"],
        triggered: entry["triggered"],
      });
    }

    const placedLamps: PlacedLamp[] = [];
    for (const entry of rawLamps) {
      if (
        !isRecord(entry) ||
        typeof entry["id"] !== "string" ||
        !isFiniteVec3(entry["pos"]) ||
        !isFiniteVec3(entry["normal"])
      ) {
        return null;
      }
      if (placedLamps.length < MAX_PLACED_LAMPS) {
        placedLamps.push({
          id: entry["id"],
          pos: { x: entry["pos"].x, y: entry["pos"].y, z: entry["pos"].z },
          normal: { x: entry["normal"].x, y: entry["normal"].y, z: entry["normal"].z },
        });
      }
    }

    return {
      version: SAVE_VERSION,
      savedAtIso: parsed["savedAtIso"],
      seed: parsed["seed"],
      densityRleBase64: parsed["densityRleBase64"],
      player: {
        x: player["x"],
        y: player["y"],
        z: player["z"],
        yaw: player["yaw"],
        pitch: player["pitch"],
      },
      economy: {
        cash: economy["cash"],
        battery: economy["battery"],
        shovelTierIdx: economy["shovelTierIdx"],
        batteryTierIdx: economy["batteryTierIdx"],
        backpackTierIdx: economy["backpackTierIdx"],
        jetpackTierIdx: economy["jetpackTierIdx"],
        lamps: economy["lamps"],
        dynamite: economy["dynamite"],
        headlampOwned: economy["headlampOwned"] === true,
        headlampEnabled: economy["headlampEnabled"],
        vaultUnlocked: economy["vaultUnlocked"],
      },
      backpackIds,
      lootState,
      pipeState,
      placedLamps,
      stats: {
        maxDepth: stats["maxDepth"],
        totalCashEarned: stats["totalCashEarned"],
        totalDirtDug: stats["totalDirtDug"],
        treasuresCollected: stats["treasuresCollected"],
        pipesNicked: stats["pipesNicked"],
        elapsedSec: stats["elapsedSec"],
      },
    };
  } catch {
    return null;
  }
}

export function writeDigSaveData(data: DigSaveData, storage: SaveStorage | null): boolean {
  return writeStorageJson(SAVE_STORAGE_KEY, data, storage);
}

export function readDigSaveData(storage: SaveStorage | null): DigSaveData | null {
  if (!storage) {
    return null;
  }
  try {
    const raw = storage.getItem(SAVE_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    return parseDigSaveData(raw);
  } catch {
    return null;
  }
}

export function clearDigSaveData(storage: SaveStorage | null): void {
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(SAVE_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors
  }
}

function clampFiniteNonNeg(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

export function summarizeSaveData(data: DigSaveData): SaveSummary {
  const rawIdx = Number.isFinite(data.economy.shovelTierIdx)
    ? Math.floor(data.economy.shovelTierIdx)
    : 0;
  const idx = Math.max(0, Math.min(SHOVEL_TIERS.length - 1, rawIdx));
  const shovelName = SHOVEL_TIERS[idx]?.name ?? "Rusty Shovel";
  return {
    savedAtIso: data.savedAtIso,
    depth: clampFiniteNonNeg(-data.player.y),
    maxDepth: clampFiniteNonNeg(data.stats.maxDepth),
    cash: Math.floor(clampFiniteNonNeg(data.economy.cash)),
    shovelName,
    treasuresCollected: Math.floor(clampFiniteNonNeg(data.stats.treasuresCollected)),
  };
}
