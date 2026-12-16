import { createHighScoreStore } from "../../../shared/storage.ts";

const STORAGE_KEY = "silly-little-xbox-games:hoppers-crossing:records:v1";

export interface HoppersHighScoreRecord {
  readonly bestScore: number;
  readonly bestLevel: number;
}

const highScoreStore = createHighScoreStore<HoppersHighScoreRecord>(STORAGE_KEY, {
  bestScore: 0,
  bestLevel: 1,
});

export function loadHoppersHighScore(): HoppersHighScoreRecord {
  return highScoreStore.load();
}

export function saveHoppersHighScore(score: number, level: number): HoppersHighScoreRecord {
  return highScoreStore.save({ bestScore: score, bestLevel: level });
}
