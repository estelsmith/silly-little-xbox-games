import { SHOVEL_TIERS } from "./config.ts";
import type { PlacedLamp, RunStats } from "./simulation.ts";

export const SAVE_STORAGE_KEY = "silly-xbox-games:im-diggin-your-hole:save:v1";
const SAVE_VERSION = 1;

export interface SaveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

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
  try {
    if (typeof window !== "undefined") {
      return window.localStorage;
    }
  } catch {
    // Storage disabled in restricted context
  }
  return null;
}

export function encodeRleBytes(bytes: Uint8Array): string {
  const rle: number[] = [];
  let i = 0;
  while (i < bytes.length) {
    const val = bytes[i] ?? 0;
    let count = 1;
    while (i + count < bytes.length && count < 255 && bytes[i + count] === val) {
      count += 1;
    }
    rle.push(count, val);
    i += count;
  }

  // Convert byte array to base64 in chunks to avoid call-stack limits
  let binary = "";
  const chunkSize = 8192;
  for (let offset = 0; offset < rle.length; offset += chunkSize) {
    const end = Math.min(rle.length, offset + chunkSize);
    let chunk = "";
    for (let j = offset; j < end; j += 1) {
      chunk += String.fromCharCode(rle[j] ?? 0);
    }
    binary += chunk;
  }
  return btoa(binary);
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

function isFiniteNum(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function parseDigSaveData(raw: string): DigSaveData | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed["version"] !== SAVE_VERSION) {
      return null;
    }
    if (
      typeof parsed["savedAtIso"] !== "string" ||
      !isFiniteNum(parsed["seed"]) ||
      typeof parsed["densityRleBase64"] !== "string"
    ) {
      return null;
    }
    const player = parsed["player"];
    const economy = parsed["economy"];
    const stats = parsed["stats"];
    if (!isRecord(player) || !isRecord(economy) || !isRecord(stats)) {
      return null;
    }
    if (
      !isFiniteNum(player["x"]) ||
      !isFiniteNum(player["y"]) ||
      !isFiniteNum(player["z"]) ||
      !isFiniteNum(player["yaw"]) ||
      !isFiniteNum(player["pitch"])
    ) {
      return null;
    }
    if (
      !isFiniteNum(economy["cash"]) ||
      !isFiniteNum(economy["battery"]) ||
      !isFiniteNum(economy["shovelTierIdx"]) ||
      !isFiniteNum(economy["batteryTierIdx"]) ||
      !isFiniteNum(economy["backpackTierIdx"]) ||
      !isFiniteNum(economy["jetpackTierIdx"]) ||
      !isFiniteNum(economy["lamps"]) ||
      !isFiniteNum(economy["dynamite"]) ||
      typeof economy["headlampEnabled"] !== "boolean" ||
      typeof economy["vaultUnlocked"] !== "boolean"
    ) {
      return null;
    }
    if (
      !Array.isArray(parsed["backpackIds"]) ||
      !Array.isArray(parsed["lootState"]) ||
      !Array.isArray(parsed["pipeState"]) ||
      !Array.isArray(parsed["placedLamps"])
    ) {
      return null;
    }
    return parsed as unknown as DigSaveData;
  } catch {
    return null;
  }
}

export function writeDigSaveData(data: DigSaveData, storage: SaveStorage | null): boolean {
  if (!storage) {
    return false;
  }
  try {
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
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

export function summarizeSaveData(data: DigSaveData): SaveSummary {
  const idx = Math.max(
    0,
    Math.min(SHOVEL_TIERS.length - 1, Math.floor(data.economy.shovelTierIdx)),
  );
  const shovelName = SHOVEL_TIERS[idx]?.name ?? "Rusty Shovel";
  return {
    savedAtIso: data.savedAtIso,
    depth: Math.max(0, -data.player.y),
    maxDepth: data.stats.maxDepth,
    cash: data.economy.cash,
    shovelName,
    treasuresCollected: data.stats.treasuresCollected,
  };
}
