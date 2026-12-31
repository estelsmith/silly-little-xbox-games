/** The run itself. `applyCommand` and `stepGame` are the only ways the scene changes a game. */
import { nextRandom } from "../../../shared/gameMath.ts";
import {
  BRAWL_LOOT_BONUS,
  BRAWL_LOSS_WATER,
  CHEER_FULL_PAY,
  CHEER_GOOD_DIG,
  CHEER_GRAMOPHONE,
  CHEER_NO_GRUB,
  CHEER_SHORT_PAY,
  CHEER_WIN,
  DANGER_LOOT,
  DIFFICULTY,
  GRUB_PRICE,
  HP_PER_SCRAP,
  MAX_CREW,
  MAX_UNDO,
  PARTS,
  PAY_PER_CREW,
  RETREAT_HOLD_SEC,
  RETREAT_SCRAP_LOSS,
  SHORT_PAY_SHARE,
  START_GRUB,
  START_PIPS,
  START_SCRAP,
  STEP_LIMIT_SEC,
  TRADE_PIPS,
  TRADE_PIPS_GIVES_SCRAP,
  TRADE_SCRAP,
  TRADE_SCRAP_GIVES_PIPS,
  WASHUP_GRUB,
} from "../config.ts";
import type {
  BuildOp,
  CaptainIntent,
  CaptainWork,
  ChartNode,
  CommandProblem,
  DifficultyId,
  GameCommand,
  GameState,
  PartKind,
  PhaseId,
  PlacedPart,
  RunState,
  SimEvent,
} from "../contracts.ts";
import { brawlOutcome, createBrawl, stepBrawl } from "./brawl.ts";
import {
  captainWorkChoice,
  createCaptain,
  gunInReach,
  readyCaptain,
  stepCaptain,
} from "./captain.ts";
import { createChart } from "./chart.ts";
import {
  changeCheer,
  createCrewMember,
  isRaftPhase,
  readyCrew,
  soakCrew,
  stepCrew,
  wakeCrew,
} from "./crew.ts";
import {
  bankChests,
  createDig,
  currentNode,
  findsSpoons,
  gooseInReach,
  isDigOver,
  spotInReach,
  stepDig,
  tideHaul,
} from "./dig.ts";
import { canGrapnel, createDuel, regionIndex, regionSpec, stepDuel } from "./duel.ts";
import {
  TRAITS,
  createCandidates,
  headlineFor,
  refreshFreeHand,
  refundFor,
  repairCost,
  runNames,
  scoreRun,
} from "./economy.ts";
import { createFinale, finaleTargetHp, isFinaleWon, stepFinale } from "./finale.ts";
import { raftFrameFor } from "./frames.ts";
import { clearHint, stepHints } from "./hints.ts";
import { getNavGrid, nearestSafeCell } from "./nav.ts";
import { resolveOddity } from "./oddities.ts";
import {
  checkPlacement,
  checkRemoval,
  createStartingRaft,
  ensureSeaworthy,
  findPart,
  placePart,
  raftStats,
  raftToWorld,
  removePart,
  validateParts,
} from "./raft.ts";
import { pickOne } from "./rng.ts";
import { createSailing, hookTarget, stepSailing } from "./sailing.ts";
import { countHoles, stepWater } from "./water.ts";

// ---------------------------------------------------------------- creation

function createRun(seed: number, difficulty: DifficultyId): RunState {
  const rng = { value: seed >>> 0 };
  const raft = createStartingRaft();
  const nav = getNavGrid(raft);
  const names = runNames(seed);
  const home = nearestSafeCell(nav, nav.anchor);
  const second = nextRandom(rng) < 0.5 ? "crab" : "toad";
  const crew = [
    createCrewMember(1, names[0] ?? "Tansy Plume", "puffin", pickOne(rng, TRAITS), home),
    createCrewMember(2, names[1] ?? "Old Crumb", second, pickOne(rng, TRAITS), home),
  ];
  return {
    seed,
    rng,
    difficulty,
    chart: createChart(rng),
    columnIndex: 0,
    chosenNode: 0,
    pips: START_PIPS,
    scrap: START_SCRAP,
    grub: START_GRUB,
    corks: DIFFICULTY[difficulty].corks,
    water: 0,
    raft,
    crew,
    nextCrewId: 3,
    whistle: "steady",
    finaleStage: 0,
    finaleTargetHp: finaleTargetHp(0),
    hintsSeen: [],
    isAshore: false,
    tally: {
      shotsFired: 0,
      floatsHoled: 0,
      fightsWon: 0,
      brawlsWon: 0,
      chestsBanked: 0,
      mealsEaten: 0,
      timesSoggy: 0,
      corksSpent: 0,
      encounters: 0,
    },
    elapsedSec: 0,
  };
}

export function createGameState(seed: number, difficulty: DifficultyId): GameState {
  const run = createRun(seed, difficulty);
  const state: GameState = {
    phase: "title",
    overlay: "none",
    phaseSec: 0,
    run,
    captain: createCaptain(getNavGrid(run.raft).anchor),
    sailing: null,
    duel: null,
    brawl: null,
    dig: null,
    oddity: null,
    harbour: null,
    result: null,
    build: { undo: [], fresh: [] },
    hint: null,
    hintSec: 0,
    unmetJob: null,
    unmetSec: 0,
    godMode: false,
  };
  settleActors(state);
  return state;
}

/** Puts everybody on their feet, on whatever raft there is now. */
function settleActors(state: GameState): void {
  readyCaptain(state);
  readyCrew(state);
}

// ---------------------------------------------------------------- phases

function enterPhase(state: GameState, to: PhaseId, out: SimEvent[]): void {
  const from = state.phase;
  state.phase = to;
  state.phaseSec = 0;
  state.overlay = "none";
  state.build.undo.length = 0;
  state.build.fresh.length = 0;
  state.hint = null;
  state.hintSec = 0;
  state.unmetJob = null;
  state.unmetSec = 0;
  state.sailing = to === "sailing" ? createSailing(state.run) : null;
  if (to !== "fight" && to !== "brawl" && to !== "finale") {
    state.duel = null;
  }
  state.brawl = null;
  state.dig = null;
  state.oddity = null;
  state.harbour = null;
  if (to !== "result") {
    state.result = null;
  }
  settleActors(state);
  out.push({ type: "phaseChanged", from, to });
}

function enterHarbour(state: GameState, washedUp: boolean, out: SimEvent[]): void {
  const { run } = state;
  const region = regionIndex(run);
  const candidates = washedUp ? [] : createCandidates(run, region);
  enterPhase(state, "harbour", out);
  ensureSeaworthy(run.raft);
  settleActors(state);
  state.harbour = { region, washedUp, shareOut: washedUp ? "full" : "due", candidates };
}

/** Ends a column for good and shows the chart again. */
function nextColumn(state: GameState, status: "done" | "passed", out: SimEvent[]): void {
  closeColumn(state.run, status);
  enterPhase(state, "chart", out);
}

function closeColumn(run: RunState, status: "done" | "passed"): void {
  run.chart[run.columnIndex]?.nodes.forEach((node, index) => {
    node.status = index === run.chosenNode ? status : "passed";
  });
  run.columnIndex += 1;
  run.chosenNode = 0;
}

function finishRun(
  state: GameState,
  outcome: "won" | "lost",
  cause: string,
  out: SimEvent[],
): void {
  const won = outcome === "won";
  state.result = {
    outcome,
    score: scoreRun(state.run, won),
    headline: headlineFor(state.run, won),
    cause,
  };
  enterPhase(state, "result", out);
}

function lossCause(run: RunState): string {
  const holes = countHoles(run.raft);
  const where =
    run.columnIndex >= 9 ? "under Dame Hester's mill" : `off ${regionSpec(run).harbour}`;
  if (holes === 0) {
    return `Filled to the brim ${where}.`;
  }
  return `Sank ${where} with ${String(holes)} ${holes === 1 ? "hole" : "holes"} and no Corks.`;
}

/** Ashore, patched together, with a Cork fewer. */
function washUp(run: RunState): void {
  for (const part of run.raft.parts) {
    part.hp = Math.max(part.hp, PARTS[part.kind].hp / 2);
    part.holed = false;
    part.wrecked = false;
    part.jamSec = 0;
    part.reloadSec = 0;
  }
  run.water = 0;
  run.grub = Math.max(run.grub, WASHUP_GRUB);
}

function handleSwamped(state: GameState, out: SimEvent[]): void {
  const { run } = state;
  const node = currentNode(run);
  if (run.corks <= 0) {
    out.push({ type: "swamped", corksLeft: 0 });
    finishRun(state, "lost", lossCause(run), out);
    return;
  }
  run.corks -= 1;
  run.tally.corksSpent += 1;
  out.push({ type: "swamped", corksLeft: run.corks });
  washUp(run);
  // Any quay counts, even the one that was next: a Cork spent must be saved there and then.
  run.isAshore = true;
  if (node?.kind === "harbour") {
    enterHarbour(state, false, out);
    return;
  }
  if (node?.kind !== "finale") {
    closeColumn(run, "passed");
  }
  enterHarbour(state, true, out);
}

// ---------------------------------------------------------------- encounters

function cheerAll(state: GameState, amount: number, cause: string, out: SimEvent[]): void {
  for (const member of state.run.crew) {
    changeCheer(member, amount, cause, out);
  }
}

function winFight(state: GameState, boarded: boolean, out: SimEvent[]): void {
  const { run } = state;
  const spec = regionSpec(run);
  const bonus =
    (DANGER_LOOT[currentNode(run)?.danger ?? 1] ?? 1) * (boarded ? 1 + BRAWL_LOOT_BONUS : 1);
  const pips = Math.round(spec.fightPips * bonus);
  const scrap = Math.round(spec.fightScrap * bonus);
  run.pips += pips;
  run.scrap += scrap;
  run.tally.fightsWon += 1;
  run.tally.encounters += 1;
  out.push({ type: "gained", pips, scrap, grub: 0, cause: "winning the scrap" });
  cheerAll(state, CHEER_WIN, "a famous victory", out);
  nextColumn(state, "done", out);
}

function retreat(state: GameState, out: SimEvent[]): void {
  const { run } = state;
  const scrap = Math.ceil(run.scrap * RETREAT_SCRAP_LOSS);
  run.scrap -= scrap;
  out.push({ type: "gained", pips: 0, scrap: -scrap, grub: 0, cause: "dropped while fleeing" });
  nextColumn(state, "passed", out);
}

function startBrawl(state: GameState, out: SimEvent[]): void {
  const { duel } = state;
  if (!duel) {
    return;
  }
  duel.brawlUsed = true;
  for (const boarder of duel.boarders) {
    boarder.active = false;
  }
  for (const shot of duel.shots) {
    shot.active = false;
  }
  clearHint(state, "grapnel");
  const brawl = createBrawl(state);
  enterPhase(state, "brawl", out);
  state.brawl = brawl;
}

function endBrawl(state: GameState, won: boolean, out: SimEvent[]): void {
  const { duel, run } = state;
  if (won) {
    run.tally.brawlsWon += 1;
    if (duel) {
      duel.nerve = 0;
      out.push({ type: "surrendered", rival: duel.rival });
    }
    winFight(state, true, out);
    return;
  }
  if (!state.godMode) {
    run.water = Math.min(100, run.water + BRAWL_LOSS_WATER);
  }
  enterPhase(state, "fight", out);
}

function endDig(state: GameState, out: SimEvent[]): void {
  const { dig, run } = state;
  if (!dig) {
    return;
  }
  if (dig.remainingSec <= 0) {
    bankChests(state, tideHaul(dig), out);
    for (const member of run.crew) {
      if (dig.helperIds.includes(member.id)) {
        soakCrew(state, member, out);
      }
    }
  }
  if (dig.banked >= 2) {
    cheerAll(state, CHEER_GOOD_DIG, "a good haul", out);
  }
  for (const member of run.crew) {
    if (member.trait === "collectsSpoons" && findsSpoons(run)) {
      run.scrap += 2;
      out.push({ type: "gained", pips: 0, scrap: 2, grub: 0, cause: `${member.name}'s spoons` });
    }
  }
  run.tally.encounters += 1;
  nextColumn(state, "done", out);
}

/** Feelings about the trip, handed out as the leg ends. */
function settleLeg(state: GameState, out: SimEvent[]): void {
  const { run } = state;
  if (run.grub <= 0) {
    cheerAll(state, CHEER_NO_GRUB, "nothing for tea", out);
  }
  if (run.raft.parts.some((part) => part.kind === "gramophone" && !part.wrecked)) {
    cheerAll(state, CHEER_GRAMOPHONE, "the gramophone", out);
  }
  const oddLeg = run.columnIndex % 2 === 0;
  for (const member of run.crew) {
    if (member.trait === "superstitious") {
      changeCheer(member, oddLeg ? 5 : -3, oddLeg ? "a lucky leg" : "an unlucky leg", out);
    } else if (member.trait === "humsConstantly") {
      changeCheer(member, -1, "forgetting the tune", out);
      for (const other of run.crew) {
        if (other !== member) {
          changeCheer(other, 2, `${member.name} humming`, out);
        }
      }
    }
  }
}

function arrive(state: GameState, out: SimEvent[]): void {
  const { run } = state;
  const node = currentNode(run);
  settleLeg(state, out);
  if (!node) {
    enterPhase(state, "chart", out);
    return;
  }
  switch (node.kind) {
    case "harbour":
      enterHarbour(state, false, out);
      return;
    case "fight":
      enterPhase(state, "fight", out);
      state.duel = createDuel(run, node);
      return;
    case "dig":
      enterPhase(state, "dig", out);
      state.dig = createDig(run);
      return;
    case "oddity":
      enterPhase(state, "oddity", out);
      state.oddity = { id: node.oddity ?? "notBees", chosen: -1, outcomeText: "" };
      return;
    case "finale":
      enterPhase(state, "finale", out);
      state.duel = createFinale(run);
      out.push({ type: "finaleStage", stage: run.finaleStage });
  }
}

/**
 * Ends the current encounter as a success: a fight or brawl is won, a dig or oddity is finished.
 * Used by the debug panel. False when there is nothing to win.
 */
export function winEncounter(state: GameState, out: SimEvent[]): boolean {
  switch (state.phase) {
    case "fight":
      winFight(state, false, out);
      return true;
    case "brawl":
      endBrawl(state, true, out);
      return true;
    case "dig":
      endDig(state, out);
      return true;
    case "oddity":
      leaveOddity(state, out);
      return true;
    case "finale":
      finishRun(state, "won", WIN_CAUSE, out);
      return true;
    default:
      return false;
  }
}

/** Ends the run at once, for the debug panel. */
export function endRun(state: GameState, outcome: "won" | "lost", out: SimEvent[]): void {
  finishRun(state, outcome, outcome === "won" ? WIN_CAUSE : lossCause(state.run), out);
}

/** Arrives at once. False unless sailing. Used by the debug panel. */
export function skipLeg(state: GameState, out: SimEvent[]): boolean {
  if (state.phase !== "sailing") {
    return false;
  }
  arrive(state, out);
  return true;
}

const WIN_CAUSE = "The Great Stopper stays put. You sit on it.";

// ---------------------------------------------------------------- commands

function canBuildIn(phase: PhaseId): boolean {
  return phase === "sailing" || phase === "harbour";
}

function canReadCrewIn(phase: PhaseId): boolean {
  return isRaftPhase(phase) || phase === "harbour" || phase === "chart";
}

function rememberOp(state: GameState, op: BuildOp): void {
  state.build.undo.push(op);
  if (state.build.undo.length > MAX_UNDO) {
    state.build.undo.shift();
  }
}

function buyPart(
  state: GameState,
  kind: PartKind,
  col: number,
  row: number,
  out: SimEvent[],
): CommandProblem | null {
  const { run } = state;
  const { pips, scrap } = PARTS[kind];
  const problem = checkPlacement(run.raft, kind, col, row);
  if (problem !== null) {
    return problem;
  }
  if (run.pips < pips || run.scrap < scrap) {
    return "cannotAfford";
  }
  run.pips -= pips;
  run.scrap -= scrap;
  const part = placePart(run.raft, kind, col, row);
  state.build.fresh.push(part.id);
  rememberOp(state, { type: "place", part, pips, scrap });
  out.push({ type: "partChanged", partId: part.id, kind, change: "placed" });
  return null;
}

/** Berths may not drop below the number of crew sleeping in them. */
function losesBerth(run: RunState, part: PlacedPart): boolean {
  return part.kind === "wardrobe" && raftStats(run.raft).berths - 1 < run.crew.length;
}

function dismantle(state: GameState, partId: number, out: SimEvent[]): CommandProblem | null {
  const { run, build } = state;
  const part = findPart(run.raft, partId);
  const problem = checkRemoval(run.raft, partId);
  if (!part || problem !== null) {
    return problem ?? "outOfBounds";
  }
  if (losesBerth(run, part)) {
    return "noBerth";
  }
  const { pips, scrap } = refundFor(part, build.fresh.includes(partId));
  run.pips += pips;
  run.scrap += scrap;
  removePart(run.raft, partId);
  rememberOp(state, { type: "dismantle", part, pips, scrap });
  out.push({ type: "partChanged", partId, kind: part.kind, change: "removed" });
  return null;
}

function undoBuild(state: GameState, out: SimEvent[]): CommandProblem | null {
  const { run, build } = state;
  const op = build.undo[build.undo.length - 1];
  if (!op) {
    return "nothingToUndo";
  }
  const { part, pips, scrap } = op;
  if (op.type === "place") {
    const problem = checkRemoval(run.raft, part.id);
    if (problem !== null) {
      return problem;
    }
    if (losesBerth(run, part)) {
      return "noBerth";
    }
    removePart(run.raft, part.id);
    run.pips += pips;
    run.scrap += scrap;
  } else {
    if (run.pips < pips || run.scrap < scrap) {
      return "cannotAfford";
    }
    const problem = validateParts([...run.raft.parts, part]);
    if (problem !== null) {
      return problem;
    }
    run.raft.parts.push(part);
    run.raft.version += 1;
    run.pips -= pips;
    run.scrap -= scrap;
  }
  build.undo.pop();
  const change = op.type === "place" ? "removed" : "placed";
  out.push({ type: "partChanged", partId: part.id, kind: part.kind, change });
  return null;
}

function payCrew(state: GameState, full: boolean, out: SimEvent[]): CommandProblem | null {
  const { harbour, run } = state;
  if (!harbour) {
    return "wrongPhase";
  }
  if (harbour.shareOut !== "due") {
    return "alreadyPaid";
  }
  const wage = PAY_PER_CREW * run.crew.length;
  if (full && run.pips < wage) {
    return "notEnoughPips";
  }
  const paid = full ? wage : Math.min(run.pips, Math.floor(wage * SHORT_PAY_SHARE));
  run.pips -= paid;
  harbour.shareOut = full ? "full" : "short";
  out.push({ type: "gained", pips: -paid, scrap: 0, grub: 0, cause: "the share-out" });
  if (full) {
    cheerAll(state, CHEER_FULL_PAY, "full pay", out);
  } else {
    cheerAll(state, CHEER_SHORT_PAY, "short pay", out);
  }
  return null;
}

function hire(state: GameState, index: number, out: SimEvent[]): CommandProblem | null {
  const { harbour, run } = state;
  if (!harbour) {
    return "wrongPhase";
  }
  const candidate = harbour.candidates[index];
  if (!candidate || candidate.hired) {
    return "nobodyWaiting";
  }
  if (harbour.shareOut === "due") {
    return "payFirst";
  }
  if (run.crew.length >= Math.min(MAX_CREW, raftStats(run.raft).berths)) {
    return "noBerth";
  }
  const price = candidate.free ? 0 : candidate.price;
  if (run.pips < price) {
    return "notEnoughPips";
  }
  run.pips -= price;
  candidate.hired = true;
  const nav = getNavGrid(run.raft);
  run.crew.push(
    createCrewMember(
      run.nextCrewId,
      candidate.name,
      candidate.species,
      candidate.trait,
      nearestSafeCell(nav, nav.anchor),
    ),
  );
  run.nextCrewId += 1;
  out.push({ type: "gained", pips: -price, scrap: 0, grub: 0, cause: `${candidate.name} aboard` });
  return null;
}

function buyGrub(run: RunState, amount: number, out: SimEvent[]): CommandProblem | null {
  if (!Number.isInteger(amount) || amount < 1) {
    return "wrongPhase";
  }
  const price = amount * GRUB_PRICE;
  if (run.pips < price) {
    return "notEnoughPips";
  }
  run.pips -= price;
  run.grub += amount;
  out.push({ type: "gained", pips: -price, scrap: 0, grub: amount, cause: "the larder" });
  return null;
}

function trade(
  run: RunState,
  direction: "pipsToScrap" | "scrapToPips",
  out: SimEvent[],
): CommandProblem | null {
  const toScrap = direction === "pipsToScrap";
  if (toScrap ? run.pips < TRADE_PIPS : run.scrap < TRADE_SCRAP) {
    return toScrap ? "notEnoughPips" : "notEnoughScrap";
  }
  const pips = toScrap ? -TRADE_PIPS : TRADE_SCRAP_GIVES_PIPS;
  const scrap = toScrap ? TRADE_PIPS_GIVES_SCRAP : -TRADE_SCRAP;
  run.pips += pips;
  run.scrap += scrap;
  out.push({ type: "gained", pips, scrap, grub: 0, cause: "a swap" });
  return null;
}

/** Spends up to the full price, mending holes first, then whatever is worst. */
function repairAll(run: RunState, out: SimEvent[]): CommandProblem | null {
  const cost = repairCost(run.raft);
  if (cost <= 0) {
    return "nothingToRepair";
  }
  if (run.scrap <= 0) {
    return "notEnoughScrap";
  }
  const paid = Math.min(cost, run.scrap);
  run.scrap -= paid;
  let hp = paid === cost ? Infinity : paid * HP_PER_SCRAP;
  const worstFirst = [...run.raft.parts].sort(
    (a, b) =>
      Number(b.holed) - Number(a.holed) || a.hp / PARTS[a.kind].hp - b.hp / PARTS[b.kind].hp,
  );
  for (const part of worstFirst) {
    const mend = Math.min(hp, PARTS[part.kind].hp - part.hp);
    if (mend <= 0) {
      continue;
    }
    hp -= mend;
    part.hp += mend;
    const broken = part.holed || part.wrecked;
    part.holed = false;
    part.wrecked = false;
    if (broken) {
      out.push({ type: "partChanged", partId: part.id, kind: part.kind, change: "sealed" });
    }
  }
  out.push({ type: "gained", pips: 0, scrap: -paid, grub: 0, cause: "repairs" });
  return null;
}

function castOff(state: GameState, out: SimEvent[]): CommandProblem | null {
  const { harbour, run } = state;
  if (!harbour) {
    return "wrongPhase";
  }
  if (harbour.shareOut === "due") {
    return "payFirst";
  }
  ensureSeaworthy(run.raft);
  run.isAshore = false;
  if (harbour.washedUp) {
    enterPhase(state, "chart", out);
  } else {
    nextColumn(state, "done", out);
  }
  return null;
}

function chooseNode(state: GameState, index: number, out: SimEvent[]): CommandProblem | null {
  const { run } = state;
  const node: ChartNode | undefined = run.chart[run.columnIndex]?.nodes[index];
  if (state.phase !== "chart" || !node) {
    return "wrongPhase";
  }
  run.chosenNode = index;
  node.status = "chosen";
  enterPhase(state, "sailing", out);
  return null;
}

function leaveOddity(state: GameState, out: SimEvent[]): CommandProblem | null {
  if (state.phase !== "oddity") {
    return "wrongPhase";
  }
  if (state.oddity?.chosen === -1) {
    // Walking away is the same as the free first option.
    resolveOddity(state, 0, out);
  }
  state.run.tally.encounters += 1;
  nextColumn(state, "done", out);
  return null;
}

function openOverlay(
  state: GameState,
  overlay: "build" | "crew",
  out: SimEvent[],
): CommandProblem | null {
  const allowed = overlay === "build" ? canBuildIn(state.phase) : canReadCrewIn(state.phase);
  if (!allowed || state.overlay !== "none") {
    return "wrongPhase";
  }
  state.overlay = overlay;
  if (overlay === "build") {
    clearHint(state, "build");
    if (!state.run.hintsSeen.includes("build")) {
      state.run.hintsSeen.push("build");
    }
  }
  out.push({ type: "overlayChanged", overlay });
  return null;
}

function runCommand(
  state: GameState,
  command: GameCommand,
  out: SimEvent[],
): CommandProblem | null {
  const { run } = state;
  const atHarbour = state.phase === "harbour";
  const building = state.overlay === "build" && canBuildIn(state.phase);
  switch (command.type) {
    case "newRun":
      state.run = createRun(command.seed, command.difficulty);
      state.captain = createCaptain(getNavGrid(state.run.raft).anchor);
      enterHarbour(state, true, out);
      return null;
    case "continueRun":
      state.run = structuredClone(command.run);
      state.captain = createCaptain(getNavGrid(state.run.raft).anchor);
      if (state.run.isAshore) {
        enterHarbour(state, true, out);
      } else {
        enterPhase(state, "chart", out);
      }
      return null;
    case "toTitle":
      enterPhase(state, "title", out);
      return null;
    case "chooseNode":
      return chooseNode(state, command.index, out);
    case "chooseOddity":
      return state.phase === "oddity" && resolveOddity(state, command.option, out)
        ? null
        : "cannotAfford";
    case "leaveOddity":
      return leaveOddity(state, out);
    case "whistle":
      if (!isRaftPhase(state.phase)) {
        return "wrongPhase";
      }
      run.whistle = run.whistle === command.whistle ? "steady" : command.whistle;
      wakeCrew(run.crew);
      clearHint(state, "whistle");
      out.push({ type: "whistled", whistle: run.whistle });
      return null;
    case "openOverlay":
      return openOverlay(state, command.overlay, out);
    case "closeOverlay":
      if (state.overlay === "none") {
        return "wrongPhase";
      }
      state.overlay = "none";
      out.push({ type: "overlayChanged", overlay: "none" });
      return null;
    case "place":
      return building ? buyPart(state, command.kind, command.col, command.row, out) : "wrongPhase";
    case "dismantle":
      return building ? dismantle(state, command.partId, out) : "wrongPhase";
    case "undoBuild":
      return building ? undoBuild(state, out) : "wrongPhase";
    case "payCrew":
      return payCrew(state, command.full, out);
    case "hire":
      return hire(state, command.index, out);
    case "buyGrub":
      return atHarbour ? buyGrub(run, command.amount, out) : "wrongPhase";
    case "trade":
      return atHarbour ? trade(run, command.direction, out) : "wrongPhase";
    case "repairAll":
      return atHarbour ? repairAll(run, out) : "wrongPhase";
    case "castOff":
      return castOff(state, out);
  }
}

/** Applies a player choice. On refusal nothing changes except a `refused` event. */
export function applyCommand(state: GameState, command: GameCommand, out: SimEvent[]): boolean {
  const problem = runCommand(state, command, out);
  if (problem !== null) {
    out.push({ type: "refused", problem });
    return false;
  }
  if (state.harbour) {
    refreshFreeHand(state.harbour, state.run.pips);
  }
  return true;
}

// ---------------------------------------------------------------- stepping

function stepRaftPhase(
  state: GameState,
  intent: CaptainIntent,
  dtSec: number,
  out: SimEvent[],
): void {
  stepCaptain(state, intent, dtSec, out);
  stepCrew(state, dtSec, out);
  if (state.phase === "sailing") {
    stepSailing(state, intent, dtSec, out);
  } else if (state.phase === "fight") {
    stepDuel(state, intent, dtSec, out);
  } else {
    stepFinale(state, intent, dtSec, out);
  }
  stepWater(state, dtSec, out);
  finishRaftPhase(state, intent, out);
}

/** Swamping comes first: a fight won with the raft under water is still a wet one. */
function finishRaftPhase(state: GameState, intent: CaptainIntent, out: SimEvent[]): void {
  if (state.run.water >= 100) {
    handleSwamped(state, out);
  } else if (state.phase === "sailing") {
    if (state.sailing && state.sailing.remainingSec <= 0) {
      arrive(state, out);
    }
  } else if (state.phase === "finale") {
    if (isFinaleWon(state)) {
      finishRun(state, "won", WIN_CAUSE, out);
    }
  } else if (state.duel) {
    if (state.duel.nerve <= 0) {
      winFight(state, false, out);
    } else if (state.duel.retreatHoldSec >= RETREAT_HOLD_SEC) {
      retreat(state, out);
    } else if (intent.specialPressed && canGrapnel(state)) {
      startBrawl(state, out);
    }
  }
}

function stepAshore(state: GameState, intent: CaptainIntent, dtSec: number, out: SimEvent[]): void {
  stepCrew(state, dtSec, out);
  if (state.phase === "dig") {
    stepDig(state, intent, dtSec, out);
    if (isDigOver(state, intent)) {
      endDig(state, out);
    }
    return;
  }
  stepBrawl(state, intent, dtSec, out);
  const outcome = state.brawl ? brawlOutcome(state.brawl) : null;
  if (outcome !== null) {
    endBrawl(state, outcome === "won", out);
    if (state.phase === "fight" && state.run.water >= 100) {
      handleSwamped(state, out);
    }
  }
}

const popPoint = { x: 0, y: 0 };
const popFrame = { x: 0, y: 0, scale: 1, tiltRad: 0 };

/** Walkers only know raft-local places, so their puffs are moved into the world here. */
function placePuffs(from: number, out: SimEvent[]): void {
  for (let i = from; i < out.length; i += 1) {
    const event = out[i];
    if (event?.type === "popped") {
      raftToWorld(popFrame, event.x, event.y, popPoint);
      out[i] = { type: "popped", x: popPoint.x, y: popPoint.y };
    }
  }
}

function isRunning(phase: PhaseId): boolean {
  return isRaftPhase(phase) || phase === "brawl" || phase === "dig";
}

/** One fixed step. Does nothing in menus or while an overlay is open. */
export function stepGame(
  state: GameState,
  intent: CaptainIntent,
  dtSec: number,
  out: SimEvent[],
): void {
  if (state.overlay !== "none" || !isRunning(state.phase) || dtSec <= 0) {
    return;
  }
  const dt = Math.min(dtSec, STEP_LIMIT_SEC);
  const firstEvent = out.length;
  raftFrameFor(state, popFrame);
  state.phaseSec += dt;
  state.run.elapsedSec += dt;
  if (isRaftPhase(state.phase)) {
    stepRaftPhase(state, intent, dt, out);
  } else {
    stepAshore(state, intent, dt, out);
  }
  placePuffs(firstEvent, out);
  if (isRunning(state.phase)) {
    stepHints(state, dt, out);
  }
}

/** The one thing worth telling the player they could do right now. */
export function contextPrompt(state: GameState): CaptainWork | "unjam" | "grapnel" {
  const { captain, dig, phase } = state;
  if (phase === "brawl") {
    return "swing";
  }
  if (phase === "dig") {
    return dig && (gooseInReach(dig) !== null || spotInReach(dig) >= 0) ? "dig" : "none";
  }
  if (!isRaftPhase(phase) || captain.soggySec > 0) {
    return "none";
  }
  if (phase === "sailing") {
    const work = captainWorkChoice(state);
    return work === "patch" ? work : hookTarget(state) >= 0 ? "hook" : work;
  }
  if (gunInReach(state, true)) {
    return "unjam";
  }
  const work = captainWorkChoice(state);
  if (work === "swing") {
    return work;
  }
  if (canGrapnel(state)) {
    return "grapnel";
  }
  if (captain.stationPartId >= 0) {
    return "station";
  }
  return work === "patch" ? work : gunInReach(state, false) ? "station" : work;
}
