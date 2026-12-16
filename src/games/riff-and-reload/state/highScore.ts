import { createHighScoreStore } from "../../../shared/storage.ts";

const STORAGE_KEY = "silly-little-xbox-games:riff-and-reload:records:v1";

export interface HighScoreRecord {
  readonly bestScore: number;
  readonly bestWave: number;
}

const store = createHighScoreStore<HighScoreRecord>(STORAGE_KEY, {
  bestScore: 0,
  bestWave: 0,
});

export function loadHighScoreRecord(): HighScoreRecord {
  return store.load();
}

export function saveHighScoreRecord(score: number, wave: number): HighScoreRecord {
  return store.save({ bestScore: score, bestWave: wave });
}
