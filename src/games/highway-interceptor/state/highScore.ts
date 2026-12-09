import { readStorageJson, sanitizeMinInt, writeStorageJson } from "../../../shared/storage.ts";

const STORAGE_KEY = "silly-little-xbox-games:highway-interceptor:records:v1";

export interface HighwayHighScoreRecord {
  readonly bestScore: number;
  readonly bestDistanceMeters: number;
}

export function loadHighwayHighScore(): HighwayHighScoreRecord {
  const parsed = readStorageJson(STORAGE_KEY) as Partial<HighwayHighScoreRecord> | null;
  if (!parsed || typeof parsed !== "object") {
    return { bestScore: 0, bestDistanceMeters: 0 };
  }
  return {
    bestScore: sanitizeMinInt(parsed.bestScore, 0),
    bestDistanceMeters: sanitizeMinInt(parsed.bestDistanceMeters, 0),
  };
}

export function saveHighwayHighScore(
  score: number,
  distanceMeters: number,
): HighwayHighScoreRecord {
  const existing = loadHighwayHighScore();
  const next: HighwayHighScoreRecord = {
    bestScore: Math.max(existing.bestScore, sanitizeMinInt(score, 0)),
    bestDistanceMeters: Math.max(existing.bestDistanceMeters, sanitizeMinInt(distanceMeters, 0)),
  };
  if (
    next.bestScore === existing.bestScore &&
    next.bestDistanceMeters === existing.bestDistanceMeters
  ) {
    return existing;
  }
  writeStorageJson(STORAGE_KEY, next);
  return next;
}
