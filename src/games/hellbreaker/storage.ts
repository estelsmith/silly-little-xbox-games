import {
  readStorageJson,
  sanitizeMinInt,
  writeStorageJson,
  type StorageLike,
} from "../../shared/storage.ts";
import { DEFAULT_DIFFICULTY_SLIDERS, SLIDERS_STORAGE_KEY, STORAGE_KEY } from "./constants.ts";
import type {
  DifficultyPresetId,
  DifficultySliders,
  HellbreakerRecords,
  SliderTier,
} from "./types.ts";

export const DEFAULT_RECORDS: HellbreakerRecords = {
  bestScore: 0,
  bestWave: 0,
  fastestClearSec: 0,
  totalParries: 0,
};

const VALID_PRESETS: ReadonlySet<DifficultyPresetId> = new Set<DifficultyPresetId>([
  "aspiring-slayer",
  "hurt-me-plenty",
  "ultra-violence",
  "nightmare",
  "custom",
]);

function sanitizePositiveSeconds(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  const rounded = Math.round(value * 10) / 10;
  return rounded > 0 ? rounded : 0.1;
}

function sanitizePreset(value: unknown): DifficultyPresetId {
  if (typeof value === "string" && VALID_PRESETS.has(value as DifficultyPresetId)) {
    return value as DifficultyPresetId;
  }
  return DEFAULT_DIFFICULTY_SLIDERS.preset;
}

function sanitizeSteppedFloat(
  value: unknown,
  min: number,
  max: number,
  step: number,
  fallback: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  const clamped = Math.max(min, Math.min(max, value));
  const stepped = Math.round(clamped / step) * step;
  const rounded = Math.round(stepped * 100) / 100;
  return Math.max(min, Math.min(max, rounded));
}

function sanitizeTier(value: unknown, fallback: SliderTier): SliderTier {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  const clamped = Math.max(1, Math.min(5, Math.round(value)));
  return clamped as SliderTier;
}

function sanitizeSlidersRecord(raw: unknown): DifficultySliders {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_DIFFICULTY_SLIDERS };
  }
  const record = raw as Partial<Record<keyof DifficultySliders, unknown>>;
  return {
    preset: sanitizePreset(record.preset),
    gameSpeed: sanitizeSteppedFloat(
      record.gameSpeed,
      0.5,
      1.5,
      0.1,
      DEFAULT_DIFFICULTY_SLIDERS.gameSpeed,
    ),
    parryWindowTier: sanitizeTier(
      record.parryWindowTier,
      DEFAULT_DIFFICULTY_SLIDERS.parryWindowTier,
    ),
    projectileSpeedTier: sanitizeTier(
      record.projectileSpeedTier,
      DEFAULT_DIFFICULTY_SLIDERS.projectileSpeedTier,
    ),
    dazeDurationScale: sanitizeSteppedFloat(
      record.dazeDurationScale,
      0.5,
      1.5,
      0.1,
      DEFAULT_DIFFICULTY_SLIDERS.dazeDurationScale,
    ),
    damageToPlayerScale: sanitizeSteppedFloat(
      record.damageToPlayerScale,
      0.5,
      5.0,
      0.25,
      DEFAULT_DIFFICULTY_SLIDERS.damageToPlayerScale,
    ),
    damageToDemonsScale: sanitizeSteppedFloat(
      record.damageToDemonsScale,
      0.5,
      2.0,
      0.1,
      DEFAULT_DIFFICULTY_SLIDERS.damageToDemonsScale,
    ),
  };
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

export function loadDifficultySliders(storage?: StorageLike | null): DifficultySliders {
  const parsed = readStorageJson(SLIDERS_STORAGE_KEY, storage);
  return sanitizeSlidersRecord(parsed);
}

export function saveDifficultySliders(
  sliders: DifficultySliders,
  storage?: StorageLike | null,
): DifficultySliders {
  const existing = loadDifficultySliders(storage);
  const next = sanitizeSlidersRecord(sliders);

  if (
    next.preset === existing.preset &&
    next.gameSpeed === existing.gameSpeed &&
    next.parryWindowTier === existing.parryWindowTier &&
    next.projectileSpeedTier === existing.projectileSpeedTier &&
    next.dazeDurationScale === existing.dazeDurationScale &&
    next.damageToPlayerScale === existing.damageToPlayerScale &&
    next.damageToDemonsScale === existing.damageToDemonsScale
  ) {
    return existing;
  }

  writeStorageJson(SLIDERS_STORAGE_KEY, next, storage);
  return next;
}
