/** Scripted players for tests and balance runs. Not used by the game itself. */
import { nextRandom } from "../../../shared/gameMath.ts";
import { DIG_MOORING_X, PARTS, REGIONS } from "../config.ts";
import { GRID_COLS, GRID_ROWS, STEP_SEC } from "../contracts.ts";
import type {
  CaptainIntent,
  ChartNode,
  DifficultyId,
  GameState,
  PartKind,
  PlacedPart,
  RivalId,
  SimEvent,
} from "../contracts.ts";
import { solveLaunchDeg } from "./ballistics.ts";
import { neutralIntent } from "./captain.ts";
import { hookTarget } from "./sailing.ts";
import { nearestGoodSpot } from "./dig.ts";
import { regionIndex } from "./duel.ts";
import { repairCost } from "./economy.ts";
import {
  cellDistance,
  computeNavField,
  createNavField,
  getNavGrid,
  navCol,
  navRow,
  tracePath,
  workCellFor,
} from "./nav.ts";
import { checkPlacement, isGun, partWorks, raftStats } from "./raft.ts";
import { duelMuzzle } from "./shots.ts";
import { countHoles } from "./water.ts";
import { outfitForRegion, visitNode } from "./poses.ts";
import { applyCommand, createGameState, stepGame } from "./voyage.ts";

export { neutralIntent } from "./captain.ts";

export interface BotSkill {
  readonly name: string;
  /** Shots go this many degrees wide, at most. */
  readonly aimErrorDeg: number;
  /** Chance that a ready gun is actually fired in any one second; 0 never mans a gun. */
  readonly firesPerSec: number;
  readonly targetsGuns: boolean;
  /** Leaves the gun to mend holes and bail when the water is above this. */
  readonly tendsAbove: number;
  readonly whistles: boolean;
  readonly shops: boolean;
  readonly hooks: boolean;
  readonly brawls: boolean;
  readonly digs: boolean;
  /** "gentle" picks danger 1, "bold" the most dangerous, "any" at random. */
  readonly route: "gentle" | "any" | "bold";
}

export const GOOD: BotSkill = {
  name: "good",
  aimErrorDeg: 1.2,
  firesPerSec: 6,
  targetsGuns: true,
  tendsAbove: 30,
  whistles: true,
  shops: true,
  hooks: true,
  brawls: true,
  digs: true,
  route: "any",
};

export const COMPETENT: BotSkill = {
  name: "competent",
  aimErrorDeg: 5,
  firesPerSec: 1.5,
  targetsGuns: false,
  tendsAbove: 50,
  whistles: false,
  shops: true,
  hooks: true,
  brawls: false,
  digs: true,
  route: "any",
};

/** Shoots now and then, but never mends, shops, whistles or thinks about the chart. */
export const CARELESS: BotSkill = {
  name: "careless",
  aimErrorDeg: 9,
  firesPerSec: 0.4,
  targetsGuns: false,
  tendsAbove: 1000,
  whistles: false,
  shops: false,
  hooks: false,
  brawls: false,
  digs: false,
  route: "bold",
};

/** Puts the controller down whenever time is running. */
export const IDLE: BotSkill = {
  name: "idle",
  aimErrorDeg: 0,
  firesPerSec: 0,
  targetsGuns: false,
  tendsAbove: 1000,
  whistles: false,
  shops: false,
  hooks: false,
  brawls: false,
  digs: false,
  route: "any",
};

const field = createNavField();
const route: number[] = [];

/** Steers towards a nav cell the way a player with a stick would. */
function steerTo(state: GameState, target: number, intent: CaptainIntent): boolean {
  const { walker } = state.captain;
  const from = walker.cell;
  if (from === target) {
    return walker.nextCell < 0;
  }
  computeNavField(getNavGrid(state.run.raft), from, field);
  tracePath(field, target, route);
  const next = route[0];
  if (next !== undefined) {
    intent.moveX = navCol(next) - navCol(from);
    intent.moveY = navRow(from) - navRow(next);
  }
  return false;
}

export class Bot {
  readonly skill: BotSkill;
  /** The bot's own dice, so its fumbles do not disturb the game's. */
  private readonly rng: { value: number };
  private aimError = 0;
  private readonly intent = neutralIntent();

  constructor(skill: BotSkill, seed: number) {
    this.skill = skill;
    this.rng = { value: (seed * 7919 + 17) >>> 0 };
  }

  private chance(perSec: number): boolean {
    return nextRandom(this.rng) < perSec * STEP_SEC;
  }

  play(state: GameState, out: SimEvent[]): CaptainIntent {
    Object.assign(this.intent, neutralIntent());
    switch (state.phase) {
      case "sailing":
        this.sail(state);
        break;
      case "fight":
      case "finale":
        this.fight(state, out);
        break;
      case "brawl":
        this.brawl(state);
        break;
      case "dig":
        this.dig(state);
        break;
      default:
    }
    return this.intent;
  }

  private sail(state: GameState): void {
    if (this.skill.hooks && !state.captain.hook.active && hookTarget(state) >= 0) {
      this.intent.firePressed = this.chance(4);
    }
    if (this.skill.tendsAbove < 1000) {
      this.tend(state);
    }
  }

  /** Mends the worst hole, else bails. True while there is something to do. */
  private tend(state: GameState): boolean {
    const { raft, water } = state.run;
    const nav = getNavGrid(raft);
    const hole = raft.parts.find((part) => part.holed);
    if (hole) {
      const cell = workCellFor(raft, nav, hole);
      if (cellDistance(cell, state.captain.walker.cell) > 1) {
        this.leaveStation(state);
        steerTo(state, cell, this.intent);
        return true;
      }
    }
    if (hole || water > 0) {
      this.leaveStation(state);
      this.intent.workHeld = true;
      return true;
    }
    return false;
  }

  private leaveStation(state: GameState): void {
    this.intent.hopPressed = state.captain.stationPartId >= 0;
  }

  private whistle(state: GameState, out: SimEvent[]): void {
    const { run, duel } = state;
    const boarders = duel?.boarders.some((boarder) => boarder.active) ?? false;
    const wanted =
      run.water > 45 || countHoles(run.raft) >= 2
        ? "shipshape"
        : boarders
          ? "repel"
          : ("allHands" as const);
    if (run.whistle !== wanted && this.chance(1)) {
      applyCommand(state, { type: "whistle", whistle: wanted }, out);
    }
  }

  private fight(state: GameState, out: SimEvent[]): void {
    const { captain, duel, run } = state;
    if (!duel || this.skill.firesPerSec <= 0) {
      return;
    }
    if (this.skill.whistles) {
      this.whistle(state, out);
    }
    const boarderNear = duel.boarders.some(
      (boarder) => boarder.active && cellDistance(boarder.walker.cell, captain.walker.cell) <= 1,
    );
    if (boarderNear) {
      this.intent.workHeld = true;
      return;
    }
    const neglected = countHoles(run.raft) >= 2;
    if ((run.water > this.skill.tendsAbove || neglected) && this.skill.tendsAbove < 1000) {
      if (this.tend(state)) {
        return;
      }
    }
    if (this.skill.brawls && duel.nerve < duel.nerveMax * 0.5 && !duel.brawlUsed) {
      this.intent.specialPressed = this.chance(1);
    }
    this.man(state);
  }

  private man(state: GameState): void {
    const { captain, duel, run } = state;
    const gun = this.chooseGun(state);
    if (!gun || !duel) {
      return;
    }
    if (captain.stationPartId < 0 || gun.jamSec > 0) {
      const cell = workCellFor(run.raft, getNavGrid(run.raft), gun);
      if (cellDistance(cell, captain.walker.cell) <= 1) {
        this.intent.usePressed = this.chance(3);
      } else {
        steerTo(state, cell, this.intent);
      }
      return;
    }
    const target =
      (this.skill.targetsGuns
        ? duel.targets.find((item) => item.kind === "gun" && item.hp > 0)
        : undefined) ??
      duel.targets.find((item) => item.kind !== "gun" && item.hp > 0) ??
      duel.targets[0];
    if (!target) {
      return;
    }
    const muzzle = duelMuzzle(gun, { x: 0, y: 0 });
    const perfect = solveLaunchDeg(target.x - muzzle.x, muzzle.y - target.y) ?? 45;
    this.intent.aimDeg = Math.min(80, Math.max(5, perfect + this.aimError));
    if (gun.reloadSec <= 0 && Math.abs(captain.aimDeg - this.intent.aimDeg) < 0.5) {
      this.intent.firePressed = this.chance(this.skill.firesPerSec);
      if (this.intent.firePressed) {
        this.aimError = (nextRandom(this.rng) * 2 - 1) * this.skill.aimErrorDeg;
      }
    }
  }

  private chooseGun(state: GameState): PlacedPart | null {
    const { captain, run } = state;
    const guns = run.raft.parts.filter((part) => isGun(part.kind) && partWorks(part));
    return (
      guns.find((gun) => gun.id === captain.stationPartId) ??
      guns.find((gun) => gun.kind === "lobber") ??
      guns[0] ??
      null
    );
  }

  private brawl(state: GameState): void {
    const { brawl } = state;
    const me = brawl?.fighters[0];
    const foe = brawl?.fighters
      .filter((fighter) => fighter.side === "theirs" && !fighter.out)
      .sort((a, b) => a.x - b.x)[0];
    if (!brawl || !me || !foe) {
      return;
    }
    const gap = foe.x - me.x;
    this.intent.moveX = gap > 48 ? 1 : gap < 0 ? -1 : 0;
    this.intent.workHeld = Math.abs(gap) < 260;
    this.intent.hopPressed = foe.attackSec < 0.12 && Math.abs(gap) < 60 && this.chance(20);
  }

  private dig(state: GameState): void {
    const { dig } = state;
    if (!dig || !this.skill.digs) {
      return;
    }
    const goose = dig.geese.find(
      (bird) => bird.stunSec <= 0 && Math.abs(bird.x - dig.captainX) < 55,
    );
    if (goose && dig.carried > 0) {
      this.intent.workPressed = this.chance(10);
      return;
    }
    const spot = dig.spots[nearestGoodSpot(dig)];
    const homeSec = (dig.captainX - DIG_MOORING_X) / 130 + 5;
    if (!spot || dig.remainingSec < homeSec) {
      this.intent.moveX = dig.captainX > DIG_MOORING_X - 20 ? -1 : 0;
      this.intent.usePressed = dig.captainX <= DIG_MOORING_X && dig.carried === 0;
      return;
    }
    const gap = spot.x - dig.captainX;
    if (Math.abs(gap) > 20) {
      this.intent.moveX = Math.sign(gap);
    } else {
      this.intent.workHeld = true;
    }
  }

  /** Makes every menu choice at once. */
  chooseMenus(state: GameState, out: SimEvent[]): void {
    const { run } = state;
    switch (state.phase) {
      case "chart": {
        const nodes = run.chart[run.columnIndex]?.nodes ?? [];
        applyCommand(state, { type: "chooseNode", index: this.pickNode(nodes) }, out);
        break;
      }
      case "oddity": {
        const option = Math.floor(nextRandom(this.rng) * 3);
        applyCommand(state, { type: "chooseOddity", option }, out);
        applyCommand(state, { type: "leaveOddity" }, out);
        break;
      }
      case "harbour":
        this.shop(state, out);
        applyCommand(state, { type: "castOff" }, out);
        break;
      default:
    }
  }

  private pickNode(nodes: readonly ChartNode[]): number {
    if (this.skill.route === "any") {
      return Math.floor(nextRandom(this.rng) * nodes.length);
    }
    const sign = this.skill.route === "bold" ? -1 : 1;
    let best = 0;
    nodes.forEach((node, index) => {
      if (sign * node.danger < sign * (nodes[best]?.danger ?? 0)) {
        best = index;
      }
    });
    return best;
  }

  private shop(state: GameState, out: SimEvent[]): void {
    const { run } = state;
    applyCommand(state, { type: "payCrew", full: true }, out);
    applyCommand(state, { type: "payCrew", full: false }, out);
    if (!this.skill.shops) {
      return;
    }
    if (repairCost(run.raft) > 0) {
      applyCommand(state, { type: "repairAll" }, out);
    }
    while (run.grub < 12 && applyCommand(state, { type: "buyGrub", amount: 1 }, out)) {
      // Fill the larder a tin at a time.
    }
    applyCommand(state, { type: "openOverlay", overlay: "build" }, out);
    const wantBerth = run.crew.length >= raftStats(run.raft).berths && run.crew.length < 5;
    if (wantBerth && (state.harbour?.candidates.length ?? 0) > 0) {
      buyWithSupport(state, "wardrobe", out);
    }
    applyCommand(state, { type: "closeOverlay" }, out);
    applyCommand(state, { type: "hire", index: 0 }, out);
    applyCommand(state, { type: "openOverlay", overlay: "build" }, out);
    const wantGuns = REGIONS[Math.min(2, regionIndex(run) + (state.harbour?.washedUp ? 0 : 1))];
    while (raftStats(run.raft).guns < (wantGuns?.rivalGuns ?? 1)) {
      if (!buyWithSupport(state, "lobber", out)) {
        break;
      }
    }
    if (run.columnIndex > 0 && !run.raft.parts.some((part) => part.kind === "manglePump")) {
      buyWithSupport(state, "manglePump", out);
    }
    applyCommand(state, { type: "closeOverlay" }, out);
  }
}

const COLUMN_ORDER: readonly number[] = [4, 5, 3, 6, 2, 7, 1, 8, 0, 9];

function buy(state: GameState, kind: PartKind, out: SimEvent[]): boolean {
  const { run } = state;
  if (run.pips < PARTS[kind].pips || run.scrap < PARTS[kind].scrap) {
    return false;
  }
  for (let row = 0; row < GRID_ROWS; row += 1) {
    for (const col of COLUMN_ORDER) {
      if (col < GRID_COLS && checkPlacement(run.raft, kind, col, row) === null) {
        return applyCommand(state, { type: "place", kind, col, row }, out);
      }
    }
  }
  return false;
}

/** Buys a part, adding a float and a deck first when there is nowhere to put it. */
function buyWithSupport(state: GameState, kind: PartKind, out: SimEvent[]): boolean {
  if (buy(state, kind, out)) {
    return true;
  }
  const cost = PARTS[kind].scrap + PARTS.barrel.scrap + PARTS.doorDeck.scrap;
  if (state.run.scrap < cost || state.run.pips < PARTS[kind].pips) {
    return false;
  }
  return buy(state, "barrel", out) && buy(state, "doorDeck", out) && buy(state, kind, out);
}

export interface BotRun {
  readonly outcome: "won" | "lost" | "unfinished";
  readonly minutes: number;
  readonly corksSpent: number;
  readonly state: GameState;
}

/** Plays a whole voyage, start to result card. `watch` sees every step. */
export function playVoyage(
  skill: BotSkill,
  seed: number,
  difficulty: DifficultyId = "blustery",
  watch?: (state: GameState, events: readonly SimEvent[]) => void,
): BotRun {
  const state = createGameState(seed, difficulty);
  const bot = new Bot(skill, seed);
  const events: SimEvent[] = [];
  applyCommand(state, { type: "newRun", seed, difficulty }, events);
  const limit = 3 * 60 * 60 * 60;
  for (let step = 0; step < limit && state.phase !== "result"; step += 1) {
    bot.chooseMenus(state, events);
    stepGame(state, bot.play(state, events), STEP_SEC, events);
    watch?.(state, events);
    events.length = 0;
  }
  return {
    outcome: state.result?.outcome ?? "unfinished",
    minutes: state.run.elapsedSec / 60,
    corksSpent: state.run.tally.corksSpent,
    state,
  };
}

export interface CellResult {
  readonly outcome: "won" | "sunk" | "unfinished";
  readonly seconds: number;
  readonly endWater: number;
}

/** One fight at a region and danger, with the raft and crew a typical player has by then. */
export function playCell(
  skill: BotSkill,
  seed: number,
  region: number,
  danger: number,
  rival?: RivalId,
): CellResult {
  const events: SimEvent[] = [];
  const state = createGameState(seed, "blustery");
  applyCommand(state, { type: "newRun", seed, difficulty: "blustery" }, events);
  outfitForRegion(state, region);
  const [first = "gulls", second = first] = (REGIONS[region] ?? REGIONS[0]).rivals;
  const chosen = rival ?? (seed % 2 === 0 ? first : second);
  visitNode(state, region * 3, { kind: "fight", danger, rival: chosen, oddity: null }, events);
  const bot = new Bot(skill, seed);
  let seconds = 0;
  while ((state.phase === "fight" || state.phase === "brawl") && seconds < 400) {
    events.length = 0;
    stepGame(state, bot.play(state, events), STEP_SEC, events);
    seconds += STEP_SEC;
  }
  const outcome =
    state.run.tally.fightsWon > 0 ? "won" : state.run.tally.corksSpent > 0 ? "sunk" : "unfinished";
  return { outcome, seconds, endWater: state.run.water };
}
