/** Saved voyage, settings and records. Anything read back is rebuilt field by field. */
import {
  CHART_COLUMNS,
  DIFFICULTY,
  MAX_CREW,
  PARTS,
  REGIONS,
  REGION_COLUMNS,
  WHISTLE_MULT,
} from "./config.ts";
import { GRID_COLS, GRID_ROWS } from "./contracts.ts";
import type {
  ChartColumn,
  ChartNode,
  ChartNodeKind,
  CrewMember,
  DifficultyId,
  GameSettings,
  HintId,
  OddityId,
  PlacedPart,
  RaftState,
  RivalId,
  RunState,
  RunStatsTally,
  WhistleId,
} from "./contracts.ts";
import {
  createHighScoreStore,
  getSafeStorage,
  readStorageJson,
  writeStorageJson,
} from "../../shared/storage.ts";
import type { StorageLike } from "../../shared/storage.ts";
import { expectedColumnKind } from "./simulation/chart.ts";
import { createCrewMember } from "./simulation/crew.ts";
import { SPECIES, TRAITS } from "./simulation/economy.ts";
import { finaleTargetHp } from "./simulation/finale.ts";
import { getNavGrid, nearestSafeCell } from "./simulation/nav.ts";
import { ensureSeaworthy, validateParts } from "./simulation/raft.ts";

export interface TidewrackRecords {
  readonly bestScore: number;
  readonly voyagesWon: number;
}

const KEY = "silly-little-xbox-games:tidewrack-rascals";
const RUN_KEY = `${KEY}:run:v1`;
const SETTINGS_KEY = `${KEY}:settings:v1`;
const MOST = 1_000_000;

const RIVALS: readonly RivalId[] = ["gulls", "stoats", "hushmoths", "wrens"];
const ODDITY_IDS: readonly OddityId[] = ["wardrobeGuest", "gooseToll", "lonelyKeeper", "notBees"];
const HINTS: readonly HintId[] = ["hook", "build", "patch", "station", "whistle", "grapnel", "dig"];
const ENCOUNTERS: readonly ChartNodeKind[] = ["fight", "dig", "oddity"];

type Json = Readonly<Record<string, unknown>>;

function asObject(value: unknown): Json | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Json)
    : null;
}

function asList(value: unknown, longest: number): readonly unknown[] | null {
  return Array.isArray(value) && value.length <= longest ? (value as unknown[]) : null;
}

function asNumber(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;
}

function asInt(value: unknown, min: number, max: number, fallback: number): number {
  return Math.floor(asNumber(value, min, max, fallback));
}

function isInt(value: unknown, min: number, max: number): value is number {
  return Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
}

function oneOf<T extends string>(value: unknown, options: readonly T[]): T | null {
  return options.find((option) => option === value) ?? null;
}

function keysOf<T extends string>(record: Readonly<Record<T, unknown>>): readonly T[] {
  return Object.keys(record) as T[];
}

function sanitizePart(value: unknown): PlacedPart | null {
  const raw = asObject(value);
  const kind = raw && oneOf(raw["kind"], keysOf(PARTS));
  if (!raw || !kind || !isInt(raw["id"], 1, MOST)) {
    return null;
  }
  const { col, row } = raw;
  if (!isInt(col, 0, GRID_COLS - 1) || !isInt(row, 0, GRID_ROWS - 1)) {
    return null;
  }
  const spec = PARTS[kind];
  const hp = asNumber(raw["hp"], 0, spec.hp, spec.hp);
  const float = spec.partClass === "float";
  return {
    id: raw["id"],
    kind,
    col,
    row,
    hp,
    holed: float && (hp <= 0 || raw["holed"] === true),
    wrecked: !float && (hp <= 0 || raw["wrecked"] === true),
    reloadSec: asNumber(raw["reloadSec"], 0, 20, 0),
    jamSec: asNumber(raw["jamSec"], 0, 20, 0),
  };
}

function sanitizeRaft(value: unknown): RaftState | null {
  const rawParts = asList(asObject(value)?.["parts"], GRID_COLS * GRID_ROWS);
  if (!rawParts) {
    return null;
  }
  const parts: PlacedPart[] = [];
  let highest = 0;
  for (const rawPart of rawParts) {
    const part = sanitizePart(rawPart);
    if (!part || parts.some((other) => other.id === part.id)) {
      return null;
    }
    parts.push(part);
    highest = Math.max(highest, part.id);
  }
  if (validateParts(parts) !== null) {
    return null;
  }
  const raft: RaftState = { parts, nextPartId: highest + 1, version: 1 };
  ensureSeaworthy(raft);
  return raft;
}

function sanitizeCrew(value: unknown, raft: RaftState): CrewMember[] | null {
  const list = asList(value, MAX_CREW);
  if (!list) {
    return null;
  }
  const nav = getNavGrid(raft);
  const home = nearestSafeCell(nav, nav.anchor);
  const crew: CrewMember[] = [];
  for (const item of list) {
    const raw = asObject(item);
    const species = raw && oneOf(raw["species"], SPECIES);
    const trait = raw && oneOf(raw["trait"], TRAITS);
    if (!raw || !species || !trait || !isInt(raw["id"], 1, MOST)) {
      return null;
    }
    const { id, name } = raw;
    if (typeof name !== "string" || name.length === 0 || crew.some((other) => other.id === id)) {
      return null;
    }
    const member = createCrewMember(raw["id"], name.slice(0, 24), species, trait, home);
    member.belly = asNumber(raw["belly"], 0, 100, member.belly);
    member.cheer = asNumber(raw["cheer"], 0, 100, member.cheer);
    crew.push(member);
  }
  return crew;
}

function sanitizeNode(value: unknown, column: number, columnIndex: number): ChartNode | null {
  const raw = asObject(value);
  if (!raw) {
    return null;
  }
  const expected = expectedColumnKind(column);
  const kind = oneOf(raw["kind"], expected === "encounter" ? ENCOUNTERS : [expected]);
  const rival = oneOf(raw["rival"], RIVALS);
  const oddity = oneOf(raw["oddity"], ODDITY_IDS);
  if (!kind || (kind === "fight" && !rival) || (kind === "oddity" && !oddity)) {
    return null;
  }
  const past = raw["status"] === "done" ? "done" : "passed";
  return {
    id: typeof raw["id"] === "string" ? raw["id"].slice(0, 24) : `n${String(column)}`,
    kind,
    danger: kind === "harbour" ? 0 : asInt(raw["danger"], 1, 3, 1),
    rival: kind === "fight" || kind === "finale" ? rival : null,
    oddity: kind === "oddity" ? oddity : null,
    status: column < columnIndex ? past : "ahead",
  };
}

function sanitizeChart(value: unknown, columnIndex: number): ChartColumn[] | null {
  const list = asList(value, CHART_COLUMNS);
  if (list?.length !== CHART_COLUMNS) {
    return null;
  }
  const chart: ChartColumn[] = [];
  for (let index = 0; index < list.length; index += 1) {
    const rawNodes = asList(asObject(list[index])?.["nodes"], 3);
    if (!rawNodes || rawNodes.length === 0) {
      return null;
    }
    const nodes: ChartNode[] = [];
    for (const rawNode of rawNodes) {
      const node = sanitizeNode(rawNode, index, columnIndex);
      if (!node) {
        return null;
      }
      nodes.push(node);
    }
    chart.push({ region: Math.min(REGIONS.length - 1, Math.floor(index / REGION_COLUMNS)), nodes });
  }
  return chart;
}

function sanitizeTally(value: unknown): RunStatsTally {
  const raw = asObject(value) ?? {};
  const count = (key: keyof RunStatsTally): number => asInt(raw[key], 0, MOST, 0);
  return {
    shotsFired: count("shotsFired"),
    floatsHoled: count("floatsHoled"),
    fightsWon: count("fightsWon"),
    brawlsWon: count("brawlsWon"),
    chestsBanked: count("chestsBanked"),
    mealsEaten: count("mealsEaten"),
    timesSoggy: count("timesSoggy"),
    corksSpent: count("corksSpent"),
    encounters: count("encounters"),
  };
}

/** A run that is safe to play, or null if the data makes no sense. */
export function sanitizeRun(value: unknown): RunState | null {
  const raw = asObject(value);
  if (!raw || !isInt(raw["columnIndex"], 0, CHART_COLUMNS - 1)) {
    return null;
  }
  const { columnIndex } = raw;
  const difficulty = oneOf(raw["difficulty"], keysOf(DIFFICULTY));
  const rng = asObject(raw["rng"]);
  const chart = sanitizeChart(raw["chart"], columnIndex);
  const raft = sanitizeRaft(raw["raft"]);
  const crew = raft && sanitizeCrew(raw["crew"], raft);
  if (!difficulty || !rng || !isInt(rng["value"], 0, 0xffffffff) || !chart || !crew) {
    return null;
  }
  const finaleStage = asInt(raw["finaleStage"], 0, 2, 0);
  const savedHp = asList(raw["finaleTargetHp"], 8) ?? [];
  const highestId = crew.reduce((highest, member) => Math.max(highest, member.id), 0);
  return {
    seed: asInt(raw["seed"], 0, 0xffffffff, 0),
    rng: { value: rng["value"] },
    difficulty,
    chart,
    columnIndex,
    chosenNode: 0,
    pips: asInt(raw["pips"], 0, MOST, 0),
    scrap: asInt(raw["scrap"], 0, MOST, 0),
    grub: asInt(raw["grub"], 0, MOST, 0),
    corks: asInt(raw["corks"], 0, DIFFICULTY[difficulty].corks, 0),
    water: asNumber(raw["water"], 0, 99, 0),
    raft,
    crew,
    nextCrewId: highestId + 1,
    whistle: oneOf<WhistleId>(raw["whistle"], keysOf(WHISTLE_MULT)) ?? "steady",
    finaleStage,
    finaleTargetHp: finaleTargetHp(finaleStage).map((full, i) =>
      asNumber(savedHp[i], 0, full, full),
    ),
    isAshore: raw["isAshore"] === true,
    hintsSeen: HINTS.filter((hint) => asList(raw["hintsSeen"], 20)?.includes(hint)),
    tally: sanitizeTally(raw["tally"]),
    elapsedSec: asNumber(raw["elapsedSec"], 0, MOST, 0),
  };
}

export function saveRun(run: RunState, storage?: StorageLike | null): boolean {
  return writeStorageJson(RUN_KEY, run, storage);
}

export function loadRun(storage?: StorageLike | null): RunState | null {
  return sanitizeRun(readStorageJson(RUN_KEY, storage));
}

export function clearRun(storage?: StorageLike | null): void {
  try {
    (storage === undefined ? getSafeStorage() : storage)?.removeItem(RUN_KEY);
  } catch {
    // Storage blocked by the browser: there was nothing to clear.
  }
}

const DEFAULT_SETTINGS: GameSettings = {
  music: 6,
  sfx: 8,
  shake: true,
  wobble: true,
  difficulty: "blustery",
};

export function loadSettings(storage?: StorageLike | null): GameSettings {
  const raw = asObject(readStorageJson(SETTINGS_KEY, storage)) ?? {};
  return {
    music: asInt(raw["music"], 0, 10, DEFAULT_SETTINGS.music),
    sfx: asInt(raw["sfx"], 0, 10, DEFAULT_SETTINGS.sfx),
    shake: typeof raw["shake"] === "boolean" ? raw["shake"] : DEFAULT_SETTINGS.shake,
    wobble: typeof raw["wobble"] === "boolean" ? raw["wobble"] : DEFAULT_SETTINGS.wobble,
    difficulty:
      oneOf<DifficultyId>(raw["difficulty"], keysOf(DIFFICULTY)) ?? DEFAULT_SETTINGS.difficulty,
  };
}

export function saveSettings(settings: GameSettings, storage?: StorageLike | null): void {
  writeStorageJson(SETTINGS_KEY, settings, storage);
}

const recordStore = createHighScoreStore(`${KEY}:records:v1`, { bestScore: 0, voyagesWon: 0 });

export function loadRecords(storage?: StorageLike | null): TidewrackRecords {
  return recordStore.load(storage);
}

/** Keeps the best of each number and returns the result. */
export function saveRecords(
  records: TidewrackRecords,
  storage?: StorageLike | null,
): TidewrackRecords {
  return recordStore.save(records, storage);
}
