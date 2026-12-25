import { createHighScoreStore, sanitizeMinInt, type StorageLike } from "../../shared/storage.ts";
import type { GungeonRecords } from "./types.ts";

const GUNGEON_STORAGE_KEY = "silly-little-xbox-games:enter-the-gungeon:records:v1";

export const DEFAULT_GUNGEON_RECORDS: GungeonRecords = {
  bestScore: 0,
  bestChamber: 1,
  totalKills: 0,
  runsWon: 0,
  masterRoundsBest: 0,
};

const recordsStore = createHighScoreStore<GungeonRecords>(
  GUNGEON_STORAGE_KEY,
  DEFAULT_GUNGEON_RECORDS,
);

export function loadGungeonRecords(storage?: StorageLike | null): GungeonRecords {
  return recordsStore.load(storage);
}

export function saveGungeonRecords(
  candidate: GungeonRecords,
  storage?: StorageLike | null,
): GungeonRecords {
  return recordsStore.save(candidate, storage);
}

export interface GungeonRunOutcome {
  readonly score: number;
  readonly chamber: number;
  readonly kills: number;
  readonly won: boolean;
  readonly masterRounds: number;
}

export function recordGungeonRun(
  outcome: GungeonRunOutcome,
  storage?: StorageLike | null,
): GungeonRecords {
  const current = loadGungeonRecords(storage);
  const next: GungeonRecords = {
    bestScore: Math.max(current.bestScore, sanitizeMinInt(outcome.score, 0)),
    bestChamber: Math.max(current.bestChamber, sanitizeMinInt(outcome.chamber, 1)),
    totalKills: current.totalKills + sanitizeMinInt(outcome.kills, 0),
    runsWon: current.runsWon + (outcome.won ? 1 : 0),
    masterRoundsBest: Math.max(current.masterRoundsBest, sanitizeMinInt(outcome.masterRounds, 0)),
  };
  return saveGungeonRecords(next, storage);
}
