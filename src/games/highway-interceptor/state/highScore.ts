import { createHighScoreStore } from "../../../shared/storage.ts";

const STORAGE_KEY = "silly-little-xbox-games:highway-interceptor:records:v1";

export interface HighwayHighScoreRecord {
  readonly bestScore: number;
  readonly bestDistanceMeters: number;
}

const highScoreStore = createHighScoreStore<HighwayHighScoreRecord>(STORAGE_KEY, {
  bestScore: 0,
  bestDistanceMeters: 0,
});

export function loadHighwayHighScore(): HighwayHighScoreRecord {
  return highScoreStore.load();
}

export function saveHighwayHighScore(
  score: number,
  distanceMeters: number,
): HighwayHighScoreRecord {
  return highScoreStore.save({ bestScore: score, bestDistanceMeters: distanceMeters });
}
