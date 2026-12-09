import { readStorageJson, sanitizeMinInt, writeStorageJson } from "../../../shared/storage.ts";

const STORAGE_KEY = "silly-little-xbox-games:hoppers-crossing:records:v1";

export interface HoppersHighScoreRecord {
  readonly bestScore: number;
  readonly bestLevel: number;
}

export function loadHoppersHighScore(): HoppersHighScoreRecord {
  const parsed = readStorageJson(STORAGE_KEY) as Partial<HoppersHighScoreRecord> | null;
  if (!parsed || typeof parsed !== "object") {
    return { bestScore: 0, bestLevel: 1 };
  }
  return {
    bestScore: sanitizeMinInt(parsed.bestScore, 0),
    bestLevel: sanitizeMinInt(parsed.bestLevel, 1),
  };
}

export function saveHoppersHighScore(score: number, level: number): HoppersHighScoreRecord {
  const existing = loadHoppersHighScore();
  const next: HoppersHighScoreRecord = {
    bestScore: Math.max(existing.bestScore, sanitizeMinInt(score, 0)),
    bestLevel: Math.max(existing.bestLevel, sanitizeMinInt(level, 1)),
  };
  if (next.bestScore === existing.bestScore && next.bestLevel === existing.bestLevel) {
    return existing;
  }
  writeStorageJson(STORAGE_KEY, next);
  return next;
}
