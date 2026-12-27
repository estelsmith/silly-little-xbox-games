import {
  readStorageJson,
  sanitizeMinInt,
  writeStorageJson,
  type StorageLike,
} from "../../shared/storage.ts";
import { STORAGE_KEY } from "./constants.ts";
import type { HellbreakerRecords } from "./types.ts";

export const DEFAULT_RECORDS: HellbreakerRecords = {
  bestScore: 0,
  bestWave: 0,
  fastestClearSec: 0,
  totalParries: 0,
};

function sanitizePositiveSeconds(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  const rounded = Math.round(value * 10) / 10;
  return rounded > 0 ? rounded : 0.1;
}

export function loadHellbreakerRecords(storage?: StorageLike | null): HellbreakerRecords {
  const parsed = readStorageJson(STORAGE_KEY, storage);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ...DEFAULT_RECORDS };
  }
  const record = parsed as Partial<Record<keyof HellbreakerRecords, unknown>>;
  return {
    bestScore: sanitizeMinInt(record.bestScore, 0),
    bestWave: sanitizeMinInt(record.bestWave, 0),
    fastestClearSec: sanitizePositiveSeconds(record.fastestClearSec),
    totalParries: sanitizeMinInt(record.totalParries, 0),
  };
}

export function saveHellbreakerRun(
  result: {
    readonly score: number;
    readonly wave: number;
    readonly victory: boolean;
    readonly elapsedSec: number;
    readonly parries: number;
  },
  storage?: StorageLike | null,
): HellbreakerRecords {
  const existing = loadHellbreakerRecords(storage);
  const score = sanitizeMinInt(result.score, 0);
  const wave = sanitizeMinInt(result.wave, 0);
  const parries = sanitizeMinInt(result.parries, 0);
  const clearSec = result.victory ? sanitizePositiveSeconds(result.elapsedSec) : 0;

  const bestScore = Math.max(existing.bestScore, score);
  const bestWave = Math.max(existing.bestWave, wave);
  const totalParries = existing.totalParries + parries;
  const fastestClearSec =
    clearSec > 0
      ? existing.fastestClearSec === 0
        ? clearSec
        : Math.min(existing.fastestClearSec, clearSec)
      : existing.fastestClearSec;

  if (
    bestScore === existing.bestScore &&
    bestWave === existing.bestWave &&
    fastestClearSec === existing.fastestClearSec &&
    totalParries === existing.totalParries
  ) {
    return existing;
  }

  const next: HellbreakerRecords = {
    bestScore,
    bestWave,
    fastestClearSec,
    totalParries,
  };
  writeStorageJson(STORAGE_KEY, next, storage);
  return next;
}
