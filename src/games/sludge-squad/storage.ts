import {
  readStorageJson,
  sanitizeMinInt,
  writeStorageJson,
  type StorageLike,
} from "../../shared/storage.ts";
import { CLASS_ORDER, LOOK_SENSITIVITY_ORDER, OPERATION_ORDER, STORAGE_KEY } from "./constants.ts";
import type {
  CommandoClassId,
  LookSensitivityPreset,
  MissionRank,
  OperationId,
  PersistentProgress,
} from "./types.ts";

export const DEFAULT_PROGRESS: PersistentProgress = {
  bestScore: 0,
  bestRank: null,
  totalKills: 0,
  missionsCompleted: 0,
  selectedClass: "strike",
  selectedOperation: "sludge-valley",
  audioMuted: false,
  lookSensitivity: "medium",
  invertY: false,
};

const RANK_WEIGHT: Readonly<Record<MissionRank, number>> = {
  C: 1,
  B: 2,
  A: 3,
  S: 4,
};

function isMissionRank(value: unknown): value is MissionRank {
  return value === "S" || value === "A" || value === "B" || value === "C";
}

function isCommandoClassId(value: unknown): value is CommandoClassId {
  return typeof value === "string" && (CLASS_ORDER as readonly string[]).includes(value);
}

function isOperationId(value: unknown): value is OperationId {
  return typeof value === "string" && (OPERATION_ORDER as readonly string[]).includes(value);
}

function isLookSensitivityPreset(value: unknown): value is LookSensitivityPreset {
  return typeof value === "string" && (LOOK_SENSITIVITY_ORDER as readonly string[]).includes(value);
}

export function loadProgress(storage?: StorageLike | null): PersistentProgress {
  const parsed = readStorageJson(STORAGE_KEY, storage) as Partial<Record<string, unknown>> | null;
  if (!parsed || typeof parsed !== "object") {
    return { ...DEFAULT_PROGRESS };
  }

  return {
    bestScore: sanitizeMinInt(parsed["bestScore"], 0),
    bestRank: isMissionRank(parsed["bestRank"]) ? parsed["bestRank"] : null,
    totalKills: sanitizeMinInt(parsed["totalKills"], 0),
    missionsCompleted: sanitizeMinInt(parsed["missionsCompleted"], 0),
    selectedClass: isCommandoClassId(parsed["selectedClass"])
      ? parsed["selectedClass"]
      : DEFAULT_PROGRESS.selectedClass,
    selectedOperation: isOperationId(parsed["selectedOperation"])
      ? parsed["selectedOperation"]
      : "sludge-valley",
    audioMuted: typeof parsed["audioMuted"] === "boolean" ? parsed["audioMuted"] : false,
    lookSensitivity: isLookSensitivityPreset(parsed["lookSensitivity"])
      ? parsed["lookSensitivity"]
      : "medium",
    invertY: typeof parsed["invertY"] === "boolean" ? parsed["invertY"] : false,
  };
}

export function saveProgress(storage: StorageLike | null, progress: PersistentProgress): void {
  writeStorageJson(STORAGE_KEY, progress, storage);
}

export function recordMissionResult(
  current: PersistentProgress,
  result: {
    readonly victory: boolean;
    readonly score: number;
    readonly rank: MissionRank;
    readonly kills: number;
    readonly classId: CommandoClassId;
    readonly operationId?: OperationId;
  },
): PersistentProgress {
  const safeScore = sanitizeMinInt(result.score, 0);
  const safeKills = sanitizeMinInt(result.kills, 0);

  let nextRank: MissionRank | null = current.bestRank;
  if (result.victory) {
    if (nextRank === null || RANK_WEIGHT[result.rank] > RANK_WEIGHT[nextRank]) {
      nextRank = result.rank;
    }
  }

  return {
    bestScore: Math.max(current.bestScore, safeScore),
    bestRank: nextRank,
    totalKills: current.totalKills + safeKills,
    missionsCompleted: current.missionsCompleted + (result.victory ? 1 : 0),
    selectedClass: result.classId,
    selectedOperation: result.operationId ?? current.selectedOperation ?? "sludge-valley",
    audioMuted: current.audioMuted ?? false,
    lookSensitivity: current.lookSensitivity ?? "medium",
    invertY: current.invertY ?? false,
  };
}
