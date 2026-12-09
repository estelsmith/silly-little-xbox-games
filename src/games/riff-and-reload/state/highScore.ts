import { readStorageJson, sanitizeMinInt, writeStorageJson } from "../../../shared/storage.ts";

const STORAGE_KEY = "silly-little-xbox-games:riff-and-reload:records:v1";

export interface HighScoreRecord {
  readonly bestScore: number;
  readonly bestWave: number;
}

export function loadHighScoreRecord(): HighScoreRecord {
  const parsed = readStorageJson(STORAGE_KEY) as Partial<HighScoreRecord> | null;
  if (!parsed || typeof parsed !== "object") {
    return { bestScore: 0, bestWave: 0 };
  }
  return {
    bestScore: sanitizeMinInt(parsed.bestScore, 0),
    bestWave: sanitizeMinInt(parsed.bestWave, 0),
  };
}

export function saveHighScoreRecord(score: number, wave: number): HighScoreRecord {
  const existing = loadHighScoreRecord();
  const next: HighScoreRecord = {
    bestScore: Math.max(existing.bestScore, sanitizeMinInt(score, 0)),
    bestWave: Math.max(existing.bestWave, sanitizeMinInt(wave, 0)),
  };
  writeStorageJson(STORAGE_KEY, next);
  return next;
}
