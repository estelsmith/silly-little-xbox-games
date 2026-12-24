import {
  readStorageJson,
  sanitizeMinInt,
  writeStorageJson,
  type StorageLike,
} from "../../shared/storage.ts";
import { STORAGE_KEY } from "./constants.ts";
import type { GameRole, HighScoreRecord, StageId } from "./types.ts";

export function createDefaultHighScoreRecord(): HighScoreRecord {
  return {
    bestScoreByStageRole: {},
    roundsPlayed: 0,
    bestCamoPercent: 0,
  };
}

export function makeStageRoleKey(stageId: StageId, role: GameRole): string {
  return `${stageId}:${role}`;
}

export function loadHighScores(storage?: StorageLike | null): HighScoreRecord {
  const parsed = readStorageJson(STORAGE_KEY, storage);
  if (!parsed || typeof parsed !== "object") {
    return createDefaultHighScoreRecord();
  }

  const raw = parsed as Partial<Record<string, unknown>>;
  const bestScoreByStageRole: Record<string, number> = {};

  if (raw.bestScoreByStageRole && typeof raw.bestScoreByStageRole === "object") {
    const entries = Object.entries(raw.bestScoreByStageRole as Record<string, unknown>);
    for (const [key, value] of entries) {
      if (key.length > 0 && key.length <= 64) {
        const score = sanitizeMinInt(value, 0);
        if (score > 0) {
          bestScoreByStageRole[key] = score;
        }
      }
    }
  }

  const roundsPlayed = sanitizeMinInt(raw.roundsPlayed, 0);
  const bestCamoPercent = Math.min(100, sanitizeMinInt(raw.bestCamoPercent, 0));

  return {
    bestScoreByStageRole,
    roundsPlayed,
    bestCamoPercent,
  };
}

export function saveHighScores(record: HighScoreRecord, storage?: StorageLike | null): void {
  const sanitizedScores: Record<string, number> = {};
  for (const [key, value] of Object.entries(record.bestScoreByStageRole)) {
    const score = sanitizeMinInt(value, 0);
    if (score > 0) {
      sanitizedScores[key] = score;
    }
  }

  const payload: HighScoreRecord = {
    bestScoreByStageRole: sanitizedScores,
    roundsPlayed: sanitizeMinInt(record.roundsPlayed, 0),
    bestCamoPercent: Math.min(100, sanitizeMinInt(record.bestCamoPercent, 0)),
  };

  writeStorageJson(STORAGE_KEY, payload, storage);
}

export function recordRoundResult(
  current: HighScoreRecord,
  stageId: StageId,
  role: GameRole,
  score: number,
  camoPercent: number,
  storage?: StorageLike | null,
): { readonly updated: HighScoreRecord; readonly isNewBest: boolean } {
  const cleanScore = sanitizeMinInt(score, 0);
  const cleanCamo = Math.min(100, sanitizeMinInt(camoPercent, 0));
  const key = makeStageRoleKey(stageId, role);
  const previousBest = current.bestScoreByStageRole[key] ?? 0;
  const isNewBest = cleanScore > previousBest;

  const updated: HighScoreRecord = {
    bestScoreByStageRole: {
      ...current.bestScoreByStageRole,
      ...(Math.max(previousBest, cleanScore) > 0
        ? { [key]: Math.max(previousBest, cleanScore) }
        : {}),
    },
    roundsPlayed: sanitizeMinInt(current.roundsPlayed, 0) + 1,
    bestCamoPercent: Math.max(Math.min(100, sanitizeMinInt(current.bestCamoPercent, 0)), cleanCamo),
  };

  saveHighScores(updated, storage);
  return { updated, isNewBest };
}
