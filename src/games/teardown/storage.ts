import {
  readStorageJson,
  sanitizeMinInt,
  writeStorageJson,
  type StorageLike,
} from "../../shared/storage.ts";
import { STORAGE_KEY } from "./constants.ts";
import type { MissionId, MissionProgressRecord, TeardownSaveData } from "./types.ts";

const MISSION_IDS: readonly MissionId[] = ["lee-chemicals", "west-point-marina", "villa-gordon"];

function createEmptyProgress(): MissionProgressRecord {
  return {
    completed: false,
    bestStars: 0,
    bestTimeRemaining: 0,
    bestScore: 0,
  };
}

export function createDefaultTeardownSave(): TeardownSaveData {
  return {
    version: 1,
    missions: {
      "lee-chemicals": createEmptyProgress(),
      "west-point-marina": createEmptyProgress(),
      "villa-gordon": createEmptyProgress(),
    },
    totalDemolishedVoxels: 0,
    relaxedTimer: false,
  };
}

function sanitizeTimeRemaining(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.round(Math.min(999, value) * 10) / 10;
}

function sanitizeMissionRecord(raw: unknown): MissionProgressRecord {
  if (!raw || typeof raw !== "object") {
    return createEmptyProgress();
  }
  const obj = raw as Partial<Record<string, unknown>>;
  const bestStars = Math.min(3, sanitizeMinInt(obj.bestStars, 0));
  const bestScore = sanitizeMinInt(obj.bestScore, 0);
  const bestTimeRemaining = sanitizeTimeRemaining(obj.bestTimeRemaining);
  const completed = Boolean(obj.completed) || bestStars > 0;
  return {
    completed,
    bestStars,
    bestTimeRemaining,
    bestScore,
  };
}

export function loadTeardownSave(storage?: StorageLike | null): TeardownSaveData {
  const parsed = readStorageJson(STORAGE_KEY, storage);
  if (!parsed || typeof parsed !== "object") {
    return createDefaultTeardownSave();
  }
  const raw = parsed as Partial<Record<string, unknown>>;
  const rawMissions =
    raw.missions && typeof raw.missions === "object"
      ? (raw.missions as Partial<Record<string, unknown>>)
      : {};

  return {
    version: 1,
    missions: {
      "lee-chemicals": sanitizeMissionRecord(rawMissions["lee-chemicals"]),
      "west-point-marina": sanitizeMissionRecord(rawMissions["west-point-marina"]),
      "villa-gordon": sanitizeMissionRecord(rawMissions["villa-gordon"]),
    },
    totalDemolishedVoxels: sanitizeMinInt(raw.totalDemolishedVoxels, 0),
    relaxedTimer: Boolean(raw.relaxedTimer),
  };
}

export function saveTeardownSave(data: TeardownSaveData, storage?: StorageLike | null): void {
  const sanitizedMissions: Record<MissionId, MissionProgressRecord> = {
    "lee-chemicals": sanitizeMissionRecord(data.missions["lee-chemicals"]),
    "west-point-marina": sanitizeMissionRecord(data.missions["west-point-marina"]),
    "villa-gordon": sanitizeMissionRecord(data.missions["villa-gordon"]),
  };
  const payload: TeardownSaveData = {
    version: 1,
    missions: sanitizedMissions,
    totalDemolishedVoxels: sanitizeMinInt(data.totalDemolishedVoxels, 0),
    relaxedTimer: data.relaxedTimer,
  };
  writeStorageJson(STORAGE_KEY, payload, storage);
}

export function recordMissionCompletion(
  save: TeardownSaveData,
  missionId: MissionId,
  stars: number,
  timeRemaining: number,
  score: number,
  demolished: number,
): TeardownSaveData {
  const clampedStars = Math.min(3, sanitizeMinInt(stars, 1));
  const cleanScore = sanitizeMinInt(score, 0);
  const cleanTime = sanitizeTimeRemaining(timeRemaining);
  const cleanDemolished = sanitizeMinInt(demolished, 0);

  const prev = save.missions[missionId];
  const updatedRecord: MissionProgressRecord = {
    completed: true,
    bestStars: Math.max(prev.bestStars, clampedStars),
    bestTimeRemaining: Math.max(prev.bestTimeRemaining, cleanTime),
    bestScore: Math.max(prev.bestScore, cleanScore),
  };

  const nextMissions: Record<MissionId, MissionProgressRecord> = {
    "lee-chemicals": save.missions["lee-chemicals"],
    "west-point-marina": save.missions["west-point-marina"],
    "villa-gordon": save.missions["villa-gordon"],
  };
  for (const id of MISSION_IDS) {
    if (id === missionId) {
      nextMissions[id] = updatedRecord;
    }
  }

  return {
    version: 1,
    missions: nextMissions,
    totalDemolishedVoxels: sanitizeMinInt(save.totalDemolishedVoxels, 0) + cleanDemolished,
    relaxedTimer: save.relaxedTimer,
  };
}
