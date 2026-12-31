import { describe, expect, it } from "vitest";
import { nextRandom } from "../../../shared/gameMath.ts";
import {
  CAPTAIN_CLAMBER_FACTOR,
  CAPTAIN_DROP_FACTOR,
  CAPTAIN_WALK,
  CREW_WALK,
  PARTS,
  POP_AFTER_SEC,
  PART_ORDER,
} from "../config.ts";
import { CELL, GRID_COLS, GRID_ROWS, NAV_COLS, NAV_ROWS, STEP_SEC } from "../contracts.ts";
import type { PartKind, RaftState, SimEvent, Walker } from "../contracts.ts";
import {
  buildNavGrid,
  cellDistance,
  chooseCaptainStep,
  computeNavField,
  createNavField,
  createWalker,
  getNavGrid,
  isWalking,
  navCell,
  navCol,
  navRow,
  nearestSafeCell,
  sendWalker,
  stepCaptainWalker,
  stepWalker,
  tracePath,
  walkerLocal,
  walkerOrigin,
  workCellFor,
} from "./nav.ts";
import type { NavGrid } from "./nav.ts";
import {
  checkPlacement,
  createStartingRaft,
  damagePart,
  partAt,
  placePart,
  removePart,
  validateParts,
} from "./raft.ts";
import { pickOne, randomInt } from "./rng.ts";

type Layout = readonly (readonly [PartKind, number, number])[];

function raftOf(layout: Layout): RaftState {
  const raft: RaftState = { parts: [], nextPartId: 1, version: 1 };
  for (const [kind, col, row] of layout) {
    placePart(raft, kind, col, row);
  }
  return raft;
}

function expectAllReachable(raft: RaftState): void {
  const nav = buildNavGrid(raft);
  for (const part of raft.parts) {
    expect(workCellFor(raft, nav, part)).toBeGreaterThanOrEqual(0);
    const { partClass, w, h } = PARTS[part.kind];
    if (partClass === "fixture" || partClass === "room") {
      for (let dx = 0; dx < w; dx += 1) {
        for (let dy = 0; dy < h; dy += 1) {
          expect(nav.reachable[navCell(part.col + dx, part.row + dy)]).toBe(1);
        }
      }
    }
  }
}

function floats(count: number): Layout {
  return Array.from({ length: count }, (_, col) => ["barrel", col, 0] as const);
}

const SHAPES: Readonly<Record<string, Layout>> = {
  "one tall tower": [
    ["bathtub", 4, 0],
    ["doorDeck", 4, 1],
    ["doorDeck", 4, 2],
    ["doorDeck", 4, 3],
    ["doorDeck", 4, 4],
    ["lamp", 4, 5],
  ],
  "a bridge over water": [
    ["bathtub", 1, 0],
    ["bathtub", 7, 0],
    ["doorDeck", 2, 1],
    ["doorDeck", 3, 1],
    ["pianoLid", 4, 1],
    ["doorDeck", 6, 1],
    ["doorDeck", 7, 1],
    ["lobber", 4, 2],
  ],
  "a deck overhang": [
    ["bathtub", 4, 0],
    ["doorDeck", 4, 1],
    ["doorDeck", 4, 2],
    ["doorDeck", 5, 2],
    ["doorDeck", 6, 2],
    ["doorDeck", 7, 2],
    ["lobber", 7, 3],
  ],
  "a downward hook": [
    ["bathtub", 2, 0],
    ["doorDeck", 3, 1],
    ["doorDeck", 3, 2],
    ["doorDeck", 3, 3],
    ["pianoLid", 4, 3],
    ["doorDeck", 6, 3],
    ["doorDeck", 6, 2],
    ["doorDeck", 6, 1],
  ],
  "full width": [
    ...floats(GRID_COLS),
    ...Array.from({ length: GRID_COLS }, (_, col) => ["doorDeck", col, 1] as const),
    ["lobber", 0, 2],
    ["lobber", 9, 2],
  ],
  "full height with rooms": [
    ["bathtub", 4, 0],
    ["wardrobe", 4, 1],
    ["wardrobe", 4, 3],
    ["doorDeck", 4, 5],
    ["doorDeck", 5, 1],
  ],
};

describe("nav grid", () => {
  it("round-trips cells", () => {
    for (let row = 0; row < NAV_ROWS; row += 1) {
      for (let col = -1; col <= GRID_COLS; col += 1) {
        const cell = navCell(col, row);
        expect([navCol(cell), navRow(cell)]).toEqual([col, row]);
      }
    }
  });

  it("reads the starting raft", () => {
    const raft = createStartingRaft();
    const nav = getNavGrid(raft);
    expect(getNavGrid(raft)).toBe(nav);
    expect(nav.anchor).toBe(navCell(3, 4));
    expect(nav.solid[navCell(3, 1)]).toBe(1);
    expect(nav.stand[navCell(4, 2)]).toBe(1);
    expect(nav.stand[navCell(3, 3)]).toBe(1);
    expect(nav.hold[navCell(2, 1)]).toBe(1);
    expect(nav.stand[navCell(2, 1)]).toBe(0);
    expect(nav.hold[navCell(9, 5)]).toBe(0);
    placePart(raft, "barrel", 7, 0);
    expect(getNavGrid(raft)).not.toBe(nav);
  });

  it("copes with no raft at all", () => {
    const nav = buildNavGrid({ parts: [], nextPartId: 1, version: 1 });
    expect(nav.anchor).toBe(-1);
    expect(nearestSafeCell(nav, 40)).toBe(0);
    expect(nav.reachable.every((value) => value === 0)).toBe(true);
  });

  it.each(Object.entries(SHAPES))("makes all of %s walkable", (_, layout) => {
    const raft = raftOf(layout);
    expect(validateParts(raft.parts)).toBeNull();
    expectAllReachable(raft);
  });

  it("does not count a sealed cavity as reachable, nor pop anyone into it", () => {
    const raft = raftOf([
      ["bathtub", 3, 0],
      ["bathtub", 5, 0],
      ["doorDeck", 3, 1],
      ["doorDeck", 5, 1],
      ["doorDeck", 3, 2],
      ["doorDeck", 4, 2],
      ["doorDeck", 5, 2],
    ]);
    const nav = buildNavGrid(raft);
    const cavity = navCell(4, 1);
    expect(nav.stand[cavity]).toBe(1);
    expect(nav.reachable[cavity]).toBe(0);
    expect(nav.reachable[nearestSafeCell(nav, cavity)]).toBe(1);
  });
});

describe("paths", () => {
  const nav = getNavGrid(createStartingRaft());
  const field = createNavField();

  it("prefers walking to climbing and climbing to wading", () => {
    computeNavField(nav, navCell(4, 2), field);
    expect(field.cost[navCell(6, 2)]).toBe(2);
    expect(field.cost[navCell(4, 3)]).toBeCloseTo(1 / 0.6);
    const dry = field.cost[navCell(2, 1)] ?? 0;
    expect((field.cost[navCell(2, 0)] ?? 0) - dry).toBeCloseTo(5);
  });

  it("traces the cells after the source, and nothing when unreachable", () => {
    computeNavField(nav, navCell(4, 2), field);
    const path: number[] = [9];
    expect(tracePath(field, navCell(6, 2), path)).toBe(true);
    expect(path).toEqual([navCell(5, 2), navCell(6, 2)]);
    expect(tracePath(field, navCell(4, 2), path)).toBe(true);
    expect(path).toEqual([]);
    expect(tracePath(field, navCell(9, 5), path)).toBe(false);
    computeNavField(nav, -1, field);
    expect(tracePath(field, navCell(4, 2), path)).toBe(false);
  });

  it("mends buried barrels from the deck above", () => {
    const raft = createStartingRaft();
    const barrel = partAt(raft, 5, 0);
    const underWardrobe = partAt(raft, 3, 0);
    expect(barrel && workCellFor(raft, nav, barrel)).toBe(navCell(5, 2));
    expect(underWardrobe && workCellFor(raft, nav, underWardrobe)).toBe(navCell(3, 2));
  });
});

function walk(walker: Walker, nav: NavGrid, seconds: number, out: SimEvent[] = []): void {
  for (let i = 0; i < Math.round(seconds / STEP_SEC); i += 1) {
    stepWalker(walker, nav, CREW_WALK, STEP_SEC, out);
  }
}

function sentWalker(raft: RaftState, from: number, to: number): Walker {
  const nav = getNavGrid(raft);
  const field = createNavField();
  const walker = createWalker(from);
  computeNavField(nav, from, field);
  expect(sendWalker(walker, nav, field, to)).toBe(true);
  return walker;
}

describe("walkers", () => {
  it("walks at the speed asked for, without losing time at cell borders", () => {
    const raft = createStartingRaft();
    const walker = sentWalker(raft, navCell(4, 2), navCell(6, 2));
    walk(walker, getNavGrid(raft), 0.8);
    const { x } = walkerLocal(walker, { x: 0, y: 0 });
    expect(x).toBeCloseTo(4.5 * CELL + 0.8 * CREW_WALK, 3);
    expect(walker.facing).toBe(1);
    walk(walker, getNavGrid(raft), 1);
    expect(walker.cell).toBe(navCell(6, 2));
    expect(isWalking(walker)).toBe(false);
  });

  it("stops when its path is no longer there", () => {
    const raft = createStartingRaft();
    const nav = getNavGrid(raft);
    const walker = createWalker(navCell(4, 2));
    walker.navVersion = nav.version;
    walker.path.push(navCell(9, 5));
    walk(walker, nav, 0.1);
    expect(isWalking(walker)).toBe(false);
  });

  it("pops to safety when the raft goes from under it mid-step", () => {
    const raft = raftOf(SHAPES["a deck overhang"] ?? []);
    const walker = sentWalker(raft, navCell(5, 3), navCell(7, 3));
    const events: SimEvent[] = [];
    walk(walker, getNavGrid(raft), 0.7, events);
    expect(walker.nextCell).toBe(navCell(7, 3));
    for (const col of [7, 7, 6]) {
      const part = partAt(raft, col, 3) ?? partAt(raft, col, 2);
      if (part) {
        removePart(raft, part.id);
      }
    }
    walk(walker, getNavGrid(raft), STEP_SEC, events);
    expect(events.map((event) => event.type)).toEqual(["popped"]);
    expect(walker.popSec).toBeGreaterThan(0);
    const before = walkerLocal(walker, { x: 0, y: 0 });
    walk(walker, getNavGrid(raft), 1, events);
    const after = walkerLocal(walker, { x: 0, y: 0 });
    expect(after.x).toBeLessThan(before.x);
    expect(getNavGrid(raft).reachable[walker.cell]).toBe(1);
  });

  it("keeps going when a change elsewhere leaves its next cell in place", () => {
    const raft = createStartingRaft();
    const walker = sentWalker(raft, navCell(4, 2), navCell(6, 2));
    walk(walker, getNavGrid(raft), 0.2);
    placePart(raft, "barrel", 7, 0);
    const events: SimEvent[] = [];
    walk(walker, getNavGrid(raft), 1, events);
    expect(events).toEqual([]);
    expect(walker.cell).toBe(navCell(5, 2));
  });

  it("pops an actor that gets nowhere for three seconds", () => {
    const raft = createStartingRaft();
    const walker = sentWalker(raft, navCell(4, 2), navCell(6, 2));
    const events: SimEvent[] = [];
    const nav = getNavGrid(raft);
    for (let i = 0; i <= (POP_AFTER_SEC + 0.1) / STEP_SEC; i += 1) {
      stepWalker(walker, nav, 0.001, STEP_SEC, events);
    }
    expect(events.map((event) => event.type)).toEqual(["popped"]);
  });
});

function steer(raft: RaftState, from: number, x: number, y: number, seconds: number): Walker {
  const walker = createWalker(from);
  const nav = getNavGrid(raft);
  walker.navVersion = nav.version;
  for (let i = 0; i < Math.round(seconds / STEP_SEC); i += 1) {
    stepCaptainWalker(walker, nav, x, y, STEP_SEC, []);
  }
  return walker;
}

describe("steering the captain", () => {
  const raft = createStartingRaft();
  const nav = getNavGrid(raft);

  it("ignores a nudge and stops at the rail", () => {
    expect(chooseCaptainStep(nav, navCell(4, 2), 0.2, -0.2)).toBe(-1);
    expect(chooseCaptainStep(nav, navCell(6, 2), 1, 0)).toBe(-1);
    const walker = steer(raft, navCell(4, 2), 1, 0, 3);
    expect(walker.cell).toBe(navCell(6, 2));
    expect(walker.facing).toBe(1);
  });

  it("walks smoothly at captain speed", () => {
    const walker = steer(raft, navCell(4, 2), 1, 0, 0.5);
    const { x } = walkerLocal(walker, { x: 0, y: 0 });
    expect(x).toBeCloseTo(4.5 * CELL + 0.5 * CAPTAIN_WALK, 3);
  });

  it("climbs and descends, but never wades", () => {
    expect(chooseCaptainStep(nav, navCell(3, 2), 0, -1)).toBe(navCell(3, 3));
    expect(chooseCaptainStep(nav, navCell(3, 3), 0, 1)).toBe(navCell(3, 2));
    expect(chooseCaptainStep(nav, navCell(4, 2), 0, 1)).toBe(-1);
    expect(chooseCaptainStep(nav, navCell(2, 1), 0, 1)).toBe(-1);
    expect(chooseCaptainStep(nav, navCell(3, 6), 0, -1)).toBe(-1);
  });

  it("climbs briskly, drops faster, and gets from the wardrobe roof to the gun at once", () => {
    const perStep = (CAPTAIN_WALK / CELL) * STEP_SEC;
    const up = steer(raft, navCell(3, 2), 0, -1, STEP_SEC);
    expect(up.t).toBeCloseTo(perStep * CAPTAIN_CLAMBER_FACTOR);
    const down = steer(raft, navCell(3, 4), 0, 1, STEP_SEC);
    expect(down.t).toBeCloseTo(perStep * CAPTAIN_DROP_FACTOR);
    expect(steer(raft, navCell(3, 4), 1, 0, 1.4).cell).toBe(navCell(6, 2));
  });

  it("finishes a climb or a drop when the stick is let go, and never hangs in thin air", () => {
    const climbing = steer(raft, navCell(3, 2), 0, -1, 0.05);
    const resting = steer(raft, navCell(3, 4), 1, 0, 0.3);
    expect(navRow(resting.cell)).toBeGreaterThan(2);
    for (let i = 0; i < 40; i += 1) {
      stepCaptainWalker(climbing, nav, 0, 0, STEP_SEC, []);
      stepCaptainWalker(resting, nav, 0, 0, STEP_SEC, []);
    }
    for (const walker of [climbing, resting]) {
      expect(walker.t).toBe(0);
      expect(walker.nextCell).toBe(-1);
      const col = navCol(walker.cell);
      const row = navRow(walker.cell);
      const beside = navCell(col - 1, row);
      // On a deck, or with the wardrobe or its roof beside to hang on to.
      const hold = nav.stand[walker.cell] || nav.solid[beside] || nav.stand[beside];
      expect(hold).toBe(1);
    }
  });

  it("clambers over a wall and down the far side while right is held", () => {
    const wall = raftOf([
      ...floats(7),
      ...[1, 2, 3].map((row) => ["doorDeck", 3, row] as const),
      ["doorDeck", 0, 1],
      ["doorDeck", 1, 1],
      ["doorDeck", 2, 1],
      ["doorDeck", 4, 1],
      ["doorDeck", 5, 1],
      ["doorDeck", 6, 1],
    ]);
    const walker = steer(wall, navCell(1, 2), 1, 0, 6);
    expect(walker.cell).toBe(navCell(6, 2));
  });

  it("stops at a ledge with only sea below", () => {
    const shape = raftOf(SHAPES["a deck overhang"] ?? []);
    expect(steer(shape, navCell(5, 3), 1, 0, 3).cell).toBe(navCell(7, 3));
  });

  it("turns round mid-step and holds on when released", () => {
    const walker = steer(raft, navCell(4, 2), 1, 0, 0.1);
    const t = walker.t;
    expect(t).toBeGreaterThan(0);
    stepCaptainWalker(walker, nav, 0, 0, STEP_SEC, []);
    expect(walker.t).toBe(t);
    for (let i = 0; i < 30; i += 1) {
      stepCaptainWalker(walker, nav, -1, 0, STEP_SEC, []);
    }
    expect(navCol(walker.cell)).toBeLessThanOrEqual(4);
    expect(walker.facing).toBe(-1);
  });

  it("never rocks back and forth with a held direction", () => {
    for (const layout of Object.values(SHAPES)) {
      const shape = raftOf(layout);
      const grid = getNavGrid(shape);
      for (const [x, y] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        for (let cell = 0; cell < NAV_COLS * NAV_ROWS; cell += 1) {
          if (grid.reachable[cell] !== 1) {
            continue;
          }
          const seen = new Set<number>();
          for (let at = cell; at >= 0; at = chooseCaptainStep(grid, at, x, y)) {
            expect(seen.has(at)).toBe(false);
            seen.add(at);
          }
        }
      }
    }
  });
});

/** Tries 60 random parts, as a player with endless money and no plan might. */
function randomRaft(rng: { value: number }): RaftState {
  const raft = raftOf([
    ["barrel", 4, 0],
    ["doorDeck", 4, 1],
    ["lobber", 4, 2],
  ]);
  const kinds = PART_ORDER as readonly [PartKind, ...PartKind[]];
  for (let i = 0; i < 60; i += 1) {
    const kind = pickOne(rng, kinds);
    const col = randomInt(rng, GRID_COLS);
    const row = PARTS[kind].partClass === "float" ? 0 : 1 + randomInt(rng, GRID_ROWS - 1);
    if (checkPlacement(raft, kind, col, row) === null) {
      placePart(raft, kind, col, row);
    }
  }
  return raft;
}

/** Every cell the captain can steer to from `start` with the four directions. */
function steerable(nav: NavGrid, start: number): Set<number> {
  const seen = new Set([start]);
  const queue = [start];
  for (let cell = queue.pop(); cell !== undefined; cell = queue.pop()) {
    for (const [x, y] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const next = chooseCaptainStep(nav, cell, x, y);
      if (next >= 0 && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}

describe("a thousand odd rafts (I6, I7)", () => {
  it("let a steered captain get back from anywhere they can get to", () => {
    const rng = { value: 5 };
    for (let trial = 0; trial < 60; trial += 1) {
      const nav = getNavGrid(randomRaft(rng));
      for (const cell of steerable(nav, nav.anchor)) {
        expect(steerable(nav, cell).has(nav.anchor)).toBe(true);
      }
    }
  });

  it("stay reachable, and never strand a walker, however they are shot apart", () => {
    const rng = { value: 77 };
    const field = createNavField();
    for (let trial = 0; trial < 1000; trial += 1) {
      const raft = randomRaft(rng);
      const start = getNavGrid(raft);
      const walkers = [0, 1, 2].map(() => createWalker(start.anchor));
      const stranded = walkers.map(() => 0);
      for (let round = 0; round < 6; round += 1) {
        const nav = getNavGrid(raft);
        for (const walker of walkers) {
          computeNavField(nav, walkerOrigin(walker), field);
          const goal = randomInt(rng, NAV_COLS * NAV_ROWS);
          if (nav.reachable[goal] === 1) {
            sendWalker(walker, nav, field, goal);
          }
        }
        for (let step = 0; step < 24; step += 1) {
          const now = getNavGrid(raft);
          if (step === 11) {
            for (let hit = 0; hit < 3; hit += 1) {
              const target = raft.parts[randomInt(rng, raft.parts.length)];
              damagePart(raft, target?.id ?? 0, 10 + nextRandom(rng) * 90, []);
            }
            if (validateParts(raft.parts) !== null) {
              throw new Error(`raft ${String(trial)} broke: ${String(validateParts(raft.parts))}`);
            }
          }
          walkers.forEach((walker, index) => {
            stepWalker(walker, now, CREW_WALK, STEP_SEC * 4, []);
            const safe = getNavGrid(raft).reachable[walkerOrigin(walker)] === 1;
            stranded[index] = safe ? 0 : (stranded[index] ?? 0) + STEP_SEC * 4;
            if ((stranded[index] ?? 0) > 3) {
              throw new Error(`raft ${String(trial)} stranded a walker`);
            }
          });
        }
      }
      if (trial % 25 === 0) {
        expectAllReachable(raft);
      }
    }
    expect(cellDistance(navCell(0, 0), navCell(3, 5))).toBe(5);
  }, 60_000);
});
