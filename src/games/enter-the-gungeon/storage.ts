import {
  readStorageJson,
  sanitizeMinInt,
  type StorageLike,
  writeStorageJson,
} from "../../shared/storage.ts";
import { ACTIVE_ITEMS, BOSSES, ENEMIES, GUNS, PASSIVES } from "./catalog.ts";
import type {
  ActiveItemId,
  BossKind,
  EnemyKind,
  GunId,
  GungeonRecords,
  PassiveId,
} from "./types.ts";

const GUNGEON_STORAGE_KEY = "silly-little-xbox-games:enter-the-gungeon:records:v1";

export const DEFAULT_GUNGEON_RECORDS: GungeonRecords = {
  bestScore: 0,
  bestChamber: 1,
  totalKills: 0,
  runsWon: 0,
  masterRoundsBest: 0,
  hegemonyCredits: 0,
  unlockedGuns: [],
  discoveredGuns: [],
  discoveredPassives: [],
  discoveredActives: [],
  discoveredEnemies: [],
  discoveredBosses: [],
};

const VALID_GUN_IDS = new Set<string>(Object.keys(GUNS));
const VALID_PASSIVE_IDS = new Set<string>(Object.keys(PASSIVES));
const VALID_ACTIVE_IDS = new Set<string>(Object.keys(ACTIVE_ITEMS));
const VALID_ENEMY_KINDS = new Set<string>(Object.keys(ENEMIES));
const VALID_BOSS_KINDS = new Set<string>(Object.keys(BOSSES));

function sanitizeIdList<T extends string>(raw: unknown, validSet: ReadonlySet<string>): T[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of raw) {
    if (typeof item === "string" && validSet.has(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item as T);
    }
  }
  return out;
}

function mergeIdLists<T extends string>(
  existing: readonly T[],
  incoming: readonly T[],
  validSet: ReadonlySet<string>,
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of existing) {
    if (validSet.has(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  for (const item of incoming) {
    if (validSet.has(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

function listsEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

function cloneDefaultRecords(): GungeonRecords {
  return {
    ...DEFAULT_GUNGEON_RECORDS,
    unlockedGuns: [],
    discoveredGuns: [],
    discoveredPassives: [],
    discoveredActives: [],
    discoveredEnemies: [],
    discoveredBosses: [],
  };
}

export function loadGungeonRecords(storage?: StorageLike | null): GungeonRecords {
  const parsed = readStorageJson(GUNGEON_STORAGE_KEY, storage) as Partial<
    Record<string, unknown>
  > | null;
  if (!parsed || typeof parsed !== "object") {
    return cloneDefaultRecords();
  }
  return {
    bestScore: sanitizeMinInt(parsed.bestScore, 0),
    bestChamber: sanitizeMinInt(parsed.bestChamber, 1),
    totalKills: sanitizeMinInt(parsed.totalKills, 0),
    runsWon: sanitizeMinInt(parsed.runsWon, 0),
    masterRoundsBest: sanitizeMinInt(parsed.masterRoundsBest, 0),
    hegemonyCredits: sanitizeMinInt(parsed.hegemonyCredits, 0),
    unlockedGuns: sanitizeIdList<GunId>(parsed.unlockedGuns, VALID_GUN_IDS),
    discoveredGuns: sanitizeIdList<GunId>(parsed.discoveredGuns, VALID_GUN_IDS),
    discoveredPassives: sanitizeIdList<PassiveId>(parsed.discoveredPassives, VALID_PASSIVE_IDS),
    discoveredActives: sanitizeIdList<ActiveItemId>(parsed.discoveredActives, VALID_ACTIVE_IDS),
    discoveredEnemies: sanitizeIdList<EnemyKind>(parsed.discoveredEnemies, VALID_ENEMY_KINDS),
    discoveredBosses: sanitizeIdList<BossKind>(parsed.discoveredBosses, VALID_BOSS_KINDS),
  };
}

export function saveGungeonRecords(
  candidate: GungeonRecords,
  storage?: StorageLike | null,
): GungeonRecords {
  const existing = loadGungeonRecords(storage);
  const next: GungeonRecords = {
    bestScore: Math.max(existing.bestScore, sanitizeMinInt(candidate.bestScore, 0)),
    bestChamber: Math.max(existing.bestChamber, sanitizeMinInt(candidate.bestChamber, 1)),
    totalKills: Math.max(existing.totalKills, sanitizeMinInt(candidate.totalKills, 0)),
    runsWon: Math.max(existing.runsWon, sanitizeMinInt(candidate.runsWon, 0)),
    masterRoundsBest: Math.max(
      existing.masterRoundsBest,
      sanitizeMinInt(candidate.masterRoundsBest, 0),
    ),
    hegemonyCredits: sanitizeMinInt(candidate.hegemonyCredits, 0),
    unlockedGuns: mergeIdLists(existing.unlockedGuns, candidate.unlockedGuns, VALID_GUN_IDS),
    discoveredGuns: mergeIdLists(existing.discoveredGuns, candidate.discoveredGuns, VALID_GUN_IDS),
    discoveredPassives: mergeIdLists(
      existing.discoveredPassives,
      candidate.discoveredPassives,
      VALID_PASSIVE_IDS,
    ),
    discoveredActives: mergeIdLists(
      existing.discoveredActives,
      candidate.discoveredActives,
      VALID_ACTIVE_IDS,
    ),
    discoveredEnemies: mergeIdLists(
      existing.discoveredEnemies,
      candidate.discoveredEnemies,
      VALID_ENEMY_KINDS,
    ),
    discoveredBosses: mergeIdLists(
      existing.discoveredBosses,
      candidate.discoveredBosses,
      VALID_BOSS_KINDS,
    ),
  };

  const changed =
    next.bestScore !== existing.bestScore ||
    next.bestChamber !== existing.bestChamber ||
    next.totalKills !== existing.totalKills ||
    next.runsWon !== existing.runsWon ||
    next.masterRoundsBest !== existing.masterRoundsBest ||
    next.hegemonyCredits !== existing.hegemonyCredits ||
    !listsEqual(next.unlockedGuns, existing.unlockedGuns) ||
    !listsEqual(next.discoveredGuns, existing.discoveredGuns) ||
    !listsEqual(next.discoveredPassives, existing.discoveredPassives) ||
    !listsEqual(next.discoveredActives, existing.discoveredActives) ||
    !listsEqual(next.discoveredEnemies, existing.discoveredEnemies) ||
    !listsEqual(next.discoveredBosses, existing.discoveredBosses);

  if (!changed) {
    return existing;
  }

  writeStorageJson(GUNGEON_STORAGE_KEY, next, storage);
  return next;
}

export interface GungeonRunOutcome {
  readonly score: number;
  readonly chamber: number;
  readonly kills: number;
  readonly won: boolean;
  readonly masterRounds: number;
  readonly hegemonyEarned?: number;
  readonly discoveredGuns?: readonly GunId[];
  readonly discoveredPassives?: readonly PassiveId[];
  readonly discoveredActives?: readonly ActiveItemId[];
  readonly discoveredEnemies?: readonly EnemyKind[];
  readonly discoveredBosses?: readonly BossKind[];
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
    hegemonyCredits: current.hegemonyCredits + sanitizeMinInt(outcome.hegemonyEarned ?? 0, 0),
    unlockedGuns: current.unlockedGuns,
    discoveredGuns: mergeIdLists(
      current.discoveredGuns,
      outcome.discoveredGuns ?? [],
      VALID_GUN_IDS,
    ),
    discoveredPassives: mergeIdLists(
      current.discoveredPassives,
      outcome.discoveredPassives ?? [],
      VALID_PASSIVE_IDS,
    ),
    discoveredActives: mergeIdLists(
      current.discoveredActives,
      outcome.discoveredActives ?? [],
      VALID_ACTIVE_IDS,
    ),
    discoveredEnemies: mergeIdLists(
      current.discoveredEnemies,
      outcome.discoveredEnemies ?? [],
      VALID_ENEMY_KINDS,
    ),
    discoveredBosses: mergeIdLists(
      current.discoveredBosses,
      outcome.discoveredBosses ?? [],
      VALID_BOSS_KINDS,
    ),
  };
  return saveGungeonRecords(next, storage);
}
