/** Prices, wages, refunds, advice and the final reckoning. */
import {
  CREW_NAMES,
  HP_PER_SCRAP,
  PARTS,
  REFUND_USED,
  REGIONS,
  REGION_COLUMNS,
  SCORE_CORK,
  SCORE_CREW,
  SCORE_ENCOUNTER,
  SCORE_REGION,
  SCORE_WIN,
} from "../config.ts";
import type {
  CrewCandidate,
  GameState,
  HarbourState,
  PartKind,
  PlacedPart,
  RaftState,
  RunState,
  SpeciesId,
  TraitId,
} from "../contracts.ts";
import { regionIndex } from "./duel.ts";
import { raftStats } from "./raft.ts";
import { pickOne, shuffle } from "./rng.ts";
import { countHoles } from "./water.ts";

export const SPECIES: readonly SpeciesId[] = ["otter", "puffin", "crab", "toad", "hedgehog"];
export const TRAITS: readonly [TraitId, ...TraitId[]] = [
  "humsConstantly",
  "collectsSpoons",
  "terriblyPolite",
  "thinksItsCaptain",
  "superstitious",
  "turnipFriend",
];
const CANDIDATES = 3;

/** Names in the order this run hands them out, so nobody meets the same one twice. */
export function runNames(seed: number): string[] {
  return shuffle({ value: seed >>> 0 }, [...CREW_NAMES]);
}

export function createCandidates(run: RunState, region: number): CrewCandidate[] {
  const spec = REGIONS[region] ?? REGIONS[0];
  const names = runNames(run.seed);
  const aboard = new Set(run.crew.map((member) => member.species));
  const missing = shuffle(
    run.rng,
    SPECIES.filter((species) => !aboard.has(species)),
  );
  const others = shuffle(
    run.rng,
    SPECIES.filter((species) => species !== missing[0]),
  );
  const order = [...missing.slice(0, 1), ...others];
  const candidates: CrewCandidate[] = [];
  for (let i = 0; i < CANDIDATES; i += 1) {
    candidates.push({
      name: names[2 + region * CANDIDATES + i] ?? "Gorsey",
      species: order[i] ?? "otter",
      trait: pickOne(run.rng, TRAITS),
      price: spec.recruitPips,
      free: false,
      hired: false,
    });
  }
  return offerFreeHand(candidates, run.pips);
}

/** If nobody is affordable, and nobody was hired here yet, the first works for nothing. */
function offerFreeHand(candidates: CrewCandidate[], pips: number): CrewCandidate[] {
  const anyHired = candidates.some((candidate) => candidate.hired);
  const broke = !anyHired && candidates.every((candidate) => candidate.price > pips);
  return candidates.map((candidate, index) => ({ ...candidate, free: broke && index === 0 }));
}

/** Call after money changes hands at a harbour. */
export function refreshFreeHand(harbour: HarbourState, pips: number): void {
  offerFreeHand(harbour.candidates, pips).forEach((candidate, index) => {
    if (candidate.free !== harbour.candidates[index]?.free) {
      harbour.candidates[index] = candidate;
    }
  });
}

export function repairCost(raft: RaftState): number {
  let missing = 0;
  for (const part of raft.parts) {
    missing += PARTS[part.kind].hp - part.hp;
  }
  return Math.max(0, Math.ceil(missing / HP_PER_SCRAP - 1e-6));
}

export function refundFor(
  part: PlacedPart,
  fresh: boolean,
): { readonly scrap: number; readonly pips: number } {
  const { scrap, pips } = PARTS[part.kind];
  return fresh
    ? { scrap, pips }
    : { scrap: Math.floor(scrap * REFUND_USED), pips: Math.floor(pips * REFUND_USED) };
}

const THIN_MARGIN = 0.15;

/** The part the build screen opens on. Only ever a suggestion. */
export function suggestedPart(state: GameState): PartKind {
  const { run, harbour } = state;
  const stats = raftStats(run.raft);
  if (stats.buoyancy - stats.weight < stats.buoyancy * THIN_MARGIN) {
    return "bathtub";
  }
  const recruits = harbour?.candidates.some((candidate) => !candidate.hired) ?? false;
  if (recruits && stats.berths <= run.crew.length) {
    return "wardrobe";
  }
  const region = regionIndex(run);
  if (stats.guns < (REGIONS[region] ?? REGIONS[0]).rivalGuns) {
    return "lobber";
  }
  const has = (kind: PartKind): boolean => run.raft.parts.some((part) => part.kind === kind);
  const wishes: readonly PartKind[] =
    region === 0 ? ["manglePump", "bedsheetSail"] : ["manglePump", "lamp", "galley", "gramophone"];
  return wishes.find((kind) => !has(kind)) ?? "pianoLid";
}

/** Regions whose harbour has been left behind. */
export function regionsFinished(run: RunState): number {
  return Math.min(REGIONS.length, Math.floor(run.columnIndex / REGION_COLUMNS));
}

export function scoreRun(run: RunState, won: boolean): number {
  return (
    run.pips +
    SCORE_ENCOUNTER * run.tally.encounters +
    SCORE_REGION * regionsFinished(run) +
    SCORE_CREW * run.crew.length +
    (won ? SCORE_WIN + SCORE_CORK * run.corks : 0)
  );
}

export function headlineFor(run: RunState, won: boolean): string {
  if (won) {
    return run.tally.corksSpent === 0
      ? "RASCALS SIT ON CORK, SPILL NOTHING"
      : "SEA STAYS PUT, HERON LIVID";
  }
  if (run.columnIndex >= REGIONS.length * REGION_COLUMNS) {
    return "HERON 1, FURNITURE 0";
  }
  if (countHoles(run.raft) >= 3) {
    return "RAFT FOUND TO BE MOSTLY HOLES";
  }
  return "WARDROBE LAST SEEN HEADING DOWN";
}
