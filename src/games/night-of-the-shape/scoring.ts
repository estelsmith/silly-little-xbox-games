import {
  getSafeStorage,
  readStorageJson,
  writeStorageJson,
  type StorageLike,
} from "../../shared/storage.ts";
import type { NightId } from "./config.ts";

export type SlasherRank = "S" | "A" | "B" | "C";

export interface NightRunStats {
  readonly nightId: NightId;
  readonly totalTargets: number;
  readonly stealthKills: number;
  readonly environmentalKills: number;
  readonly fuseBoxesSabotaged: number;
  readonly chasesTriggered: number;
  readonly bodiesDiscovered: number;
  readonly elapsedNightSec: number;
  readonly parTimeSec: number;
}

export interface NightScoreBreakdown {
  readonly baseScore: number;
  readonly stealthBonus: number;
  readonly environmentalBonus: number;
  readonly sabotageBonus: number;
  readonly speedBonus: number;
  readonly ghostBonus: number;
  readonly alertPenalty: number;
  readonly totalScore: number;
  readonly rank: SlasherRank;
  readonly rankTitle: string;
}

interface NightBestRecord {
  readonly bestScore: number;
  readonly bestRank: SlasherRank;
  readonly bestTimeSec: number;
}

export type NightRecordsMap = Partial<Record<NightId, NightBestRecord>>;

export const NIGHT_RECORDS_STORAGE_KEY = "night-of-the-shape.records.v1";

const RANK_ORDER: Record<SlasherRank, number> = {
  C: 1,
  B: 2,
  A: 3,
  S: 4,
};

export function computeNightScore(stats: NightRunStats): NightScoreBreakdown {
  const baseScore = Math.max(0, stats.totalTargets) * 100;
  const stealthBonus = Math.max(0, stats.stealthKills) * 150;
  const environmentalBonus = Math.max(0, stats.environmentalKills) * 250;
  const sabotageBonus = Math.max(0, stats.fuseBoxesSabotaged) * 150;

  // Speed bonus scales cleanly up to +600 pts when finishing well under par time
  const par = Math.max(30, stats.parTimeSec);
  const timeRatio = Math.max(0, Math.min(1, 1 - stats.elapsedNightSec / (par * 1.45)));
  const speedBonus = Math.round(timeRatio * 600);

  // Ghost bonus rewards spotless stealth play (0 alerts & 0 discovered bodies)
  const ghostBonus =
    stats.chasesTriggered === 0 && stats.bodiesDiscovered === 0
      ? 500
      : stats.chasesTriggered === 0
        ? 250
        : 0;

  const alertPenalty =
    Math.max(0, stats.chasesTriggered) * 50 + Math.max(0, stats.bodiesDiscovered) * 75;

  const bonusSubtotal = Math.max(
    0,
    stealthBonus + environmentalBonus + sabotageBonus + speedBonus + ghostBonus - alertPenalty,
  );
  const totalScore = baseScore + bonusSubtotal;

  // Rank thresholds scale proportionally with total targets so 8..12 target nights feel balanced
  const targetScale = Math.max(1, stats.totalTargets) / 12;
  const sThreshold = Math.round(3500 * targetScale);
  const aThreshold = Math.round(2700 * targetScale);
  const bThreshold = Math.round(1900 * targetScale);

  let rank: SlasherRank;
  let rankTitle: string;
  if (totalScore >= sThreshold) {
    rank = "S";
    rankTitle = "BOOGEYMAN";
  } else if (totalScore >= aThreshold) {
    rank = "A";
    rankTitle = "THE SHAPE";
  } else if (totalScore >= bThreshold) {
    rank = "B";
    rankTitle = "STALKER";
  } else {
    rank = "C";
    rankTitle = "PROWLER";
  }

  return {
    baseScore,
    stealthBonus,
    environmentalBonus,
    sabotageBonus,
    speedBonus,
    ghostBonus,
    alertPenalty,
    totalScore,
    rank,
    rankTitle,
  };
}

function isSlasherRank(value: unknown): value is SlasherRank {
  return value === "S" || value === "A" || value === "B" || value === "C";
}

function sanitizeRecord(raw: unknown): NightBestRecord | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const bestScore =
    typeof rec["bestScore"] === "number" && Number.isFinite(rec["bestScore"])
      ? Math.floor(rec["bestScore"])
      : -1;
  const bestTimeSec =
    typeof rec["bestTimeSec"] === "number" && Number.isFinite(rec["bestTimeSec"])
      ? Math.max(0, rec["bestTimeSec"])
      : -1;
  if (bestScore < 0 || bestTimeSec < 0 || !isSlasherRank(rec["bestRank"])) {
    return null;
  }
  return {
    bestScore,
    bestRank: rec["bestRank"],
    bestTimeSec,
  };
}

export function loadNightRecords(storage: StorageLike | null = getSafeStorage()): NightRecordsMap {
  const raw = readStorageJson(NIGHT_RECORDS_STORAGE_KEY, storage);
  if (!raw || typeof raw !== "object") {
    return {};
  }
  const obj = raw as Record<string, unknown>;
  const out: NightRecordsMap = {};
  for (const id of [1, 2, 3] as const) {
    const clean = sanitizeRecord(obj[String(id)]);
    if (clean) {
      out[id] = clean;
    }
  }
  return out;
}

export function saveNightRecord(
  nightId: NightId,
  score: number,
  rank: SlasherRank,
  elapsedSec: number,
  storage: StorageLike | null = getSafeStorage(),
): { readonly records: NightRecordsMap; readonly isNewRecord: boolean } {
  const safeScore = Number.isFinite(score) ? Math.max(0, Math.floor(score)) : 0;
  const safeElapsed = Number.isFinite(elapsedSec) ? Math.max(0, elapsedSec) : 0;
  const existing = loadNightRecords(storage);
  const prev = existing[nightId];
  const isNewScore = !prev || safeScore > prev.bestScore;
  const bestRank = prev && RANK_ORDER[prev.bestRank] > RANK_ORDER[rank] ? prev.bestRank : rank;
  const bestTimeSec = prev ? Math.min(prev.bestTimeSec, safeElapsed) : safeElapsed;

  const updated: NightRecordsMap = {
    ...existing,
    [nightId]: {
      bestScore: prev ? Math.max(prev.bestScore, safeScore) : safeScore,
      bestRank,
      bestTimeSec,
    },
  };
  writeStorageJson(NIGHT_RECORDS_STORAGE_KEY, updated, storage);
  return { records: updated, isNewRecord: isNewScore };
}
