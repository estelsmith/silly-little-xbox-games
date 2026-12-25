import { describe, expect, it } from "vitest";
import { PARTS, SEAL_HP, STARTING_RAFT } from "../config.ts";
import { CELL } from "../contracts.ts";
import type { PartKind, PlacedPart, RaftProblem, RaftState, SimEvent } from "../contracts.ts";
import {
  checkPlacement,
  checkRemoval,
  createStartingRaft,
  damagePart,
  dependentsOf,
  ensureSeaworthy,
  findPart,
  occupancy,
  partAt,
  patchPart,
  placePart,
  raftStats,
  raftToWorld,
  removePart,
  validateParts,
  worldToRaft,
} from "./raft.ts";

type Layout = readonly (readonly [PartKind, number, number])[];

function raftOf(layout: Layout): RaftState {
  const raft: RaftState = { parts: [], nextPartId: 1, version: 1 };
  for (const [kind, col, row] of layout) {
    placePart(raft, kind, col, row);
  }
  return raft;
}

function partOf(raft: RaftState, col: number, row: number): PlacedPart {
  const part = partAt(raft, col, row);
  if (!part) {
    throw new Error(`nothing at ${String(col)},${String(row)}`);
  }
  return part;
}

const RAIL: Layout = [
  ["barrel", 3, 0],
  ["barrel", 4, 0],
  ["doorDeck", 3, 1],
];

describe("raft rules", () => {
  it("starts with a legal raft that has room to grow", () => {
    const raft = createStartingRaft();
    expect(raft.parts).toHaveLength(STARTING_RAFT.length);
    expect(validateParts(raft.parts)).toBeNull();
    expect(raftStats(raft)).toEqual({ buoyancy: 40, weight: 14, berths: 3, guns: 1, sails: 0 });
  });

  it.each<[string, Layout, PartKind, number, number, RaftProblem | null]>([
    ["off the left edge", RAIL, "barrel", -1, 0, "outOfBounds"],
    ["over the right edge", RAIL, "bathtub", 9, 0, "outOfBounds"],
    ["over the top", RAIL, "wardrobe", 3, 5, "outOfBounds"],
    ["on another part", RAIL, "doorDeck", 3, 1, "overlap"],
    ["a float in the air", RAIL, "barrel", 4, 1, "floatsGoInWater"],
    ["a deck in the sea", RAIL, "doorDeck", 5, 0, "onlyFloatsInWater"],
    ["a gun on nothing", RAIL, "lobber", 5, 1, "needsSupport"],
    ["a wide gun half over the edge", RAIL, "doubleBass", 4, 1, "needsSupport"],
    ["a stray float", RAIL, "barrel", 8, 0, "notConnected"],
    ["a deck in mid air", RAIL, "doorDeck", 3, 4, "notConnected"],
    ["a gun on a float", RAIL, "lobber", 4, 1, null],
    ["a deck on a deck", RAIL, "doorDeck", 3, 2, null],
  ])("judges %s", (_, layout, kind, col, row, expected) => {
    expect(checkPlacement(raftOf(layout), kind, col, row)).toBe(expected);
  });

  it("refuses a load it cannot float", () => {
    const raft = raftOf([
      ["barrel", 3, 0],
      ["wardrobe", 3, 1],
      ["wardrobe", 3, 3],
    ]);
    expect(checkPlacement(raft, "pianoLid", 4, 2)).toBeNull();
    placePart(raft, "pianoLid", 4, 2);
    expect(checkPlacement(raft, "doorDeck", 6, 2)).toBe("tooHeavy");
  });

  it("allows two sails and no more", () => {
    const raft = createStartingRaft();
    placePart(raft, "bedsheetSail", 4, 2);
    placePart(raft, "bedsheetSail", 5, 2);
    placePart(raft, "barrel", 7, 0);
    expect(checkPlacement(raft, "bedsheetSail", 7, 1)).toBe("tooManySails");
  });

  it("refuses a gun walled into a cavity", () => {
    const raft = raftOf([
      ["bathtub", 3, 0],
      ["bathtub", 5, 0],
      ["doorDeck", 3, 1],
      ["lobber", 4, 1],
      ["doorDeck", 5, 1],
      ["doorDeck", 3, 2],
      ["doorDeck", 5, 2],
    ]);
    expect(validateParts(raft.parts)).toBeNull();
    expect(checkPlacement(raft, "doorDeck", 4, 2)).toBe("unreachable");
  });

  it("indexes parts by cell", () => {
    const raft = createStartingRaft();
    const cells = occupancy(raft.parts);
    expect(cells[3]?.kind).toBe("barrel");
    expect(cells[33]?.kind).toBe("wardrobe");
    expect(cells[0]).toBeNull();
    expect(partAt(raft, 3, 3)?.kind).toBe("wardrobe");
    expect(partAt(raft, 9, 5)).toBeNull();
  });
});

describe("taking parts off", () => {
  it("protects the last float, deck and gun", () => {
    const raft = raftOf([
      ["barrel", 3, 0],
      ["doorDeck", 3, 1],
      ["lobber", 3, 2],
    ]);
    for (const row of [0, 1, 2]) {
      expect(checkRemoval(raft, partOf(raft, 3, row).id)).toBe("lastOfKind");
    }
    expect(checkRemoval(raft, 99)).toBe("outOfBounds");
  });

  it("refuses to orphan anything, and names what would fall", () => {
    const raft = createStartingRaft();
    const deck = partOf(raft, 6, 1);
    const gun = partOf(raft, 6, 2);
    placePart(raft, "lobber", 4, 2);
    expect(checkRemoval(raft, deck.id)).toBe("needsSupport");
    expect(dependentsOf(raft, deck.id)).toEqual([gun.id]);
    expect(dependentsOf(raft, 999)).toEqual([]);
    expect(checkRemoval(raft, gun.id)).toBeNull();
  });

  it("lists whole towers as dependents", () => {
    const raft = raftOf([...RAIL, ["doorDeck", 3, 2], ["doorDeck", 3, 3], ["lamp", 3, 4]]);
    const base = partOf(raft, 3, 1);
    expect(dependentsOf(raft, base.id)).toHaveLength(3);
  });

  it("bumps the version only for structural changes", () => {
    const raft = createStartingRaft();
    const version = raft.version;
    damagePart(raft, 1, 5, []);
    expect(raft.version).toBe(version);
    const part = placePart(raft, "barrel", 7, 0);
    expect(raft.version).toBe(version + 1);
    removePart(raft, part.id);
    removePart(raft, part.id);
    expect(raft.version).toBe(version + 2);
  });
});

describe("damage and patching", () => {
  it("holes floats, destroys what can go, and wrecks what must stay", () => {
    const raft = createStartingRaft();
    const events: SimEvent[] = [];
    const float = partOf(raft, 3, 0);
    const wardrobe = partOf(raft, 3, 2);
    const deck = partOf(raft, 6, 1);
    for (const part of [float, wardrobe, deck]) {
      damagePart(raft, part.id, 10, events);
      expect(events).toHaveLength(0);
    }
    damagePart(raft, float.id, 999, events);
    damagePart(raft, wardrobe.id, 999, events);
    damagePart(raft, deck.id, 999, events);
    expect(events.map((event) => event.type === "partChanged" && event.change)).toEqual([
      "holed",
      "destroyed",
      "wrecked",
    ]);
    expect(float.holed).toBe(true);
    expect(findPart(raft, wardrobe.id)).toBeNull();
    expect(deck.wrecked).toBe(true);
    damagePart(raft, float.id, 5, events);
    damagePart(raft, 999, 5, events);
    expect(events).toHaveLength(3);
  });

  it("seals at 10 hp and stops at the cap", () => {
    const raft = createStartingRaft();
    const events: SimEvent[] = [];
    const float = partOf(raft, 3, 0);
    damagePart(raft, float.id, 999, []);
    patchPart(raft, float.id, SEAL_HP - 1, 0.6, events);
    expect(float.holed).toBe(true);
    patchPart(raft, float.id, 1, 0.6, events);
    expect(float.holed).toBe(false);
    expect(events).toEqual([
      { type: "partChanged", partId: float.id, kind: "barrel", change: "sealed" },
    ]);
    patchPart(raft, float.id, 500, 0.6, events);
    expect(float.hp).toBe(PARTS.barrel.hp * 0.6);
    patchPart(raft, 999, 500, 0.6, events);
    expect(events).toHaveLength(1);
  });

  it("never patches a healthy part down to the cap", () => {
    const raft = createStartingRaft();
    const float = partOf(raft, 3, 0);
    patchPart(raft, float.id, 1, 0.6, []);
    expect(float.hp).toBe(PARTS.barrel.hp);
  });
});

describe("ensureSeaworthy", () => {
  it("leaves a good raft alone", () => {
    const raft = createStartingRaft();
    expect(ensureSeaworthy(raft)).toEqual([]);
    expect(raft.version).toBe(1);
  });

  it("donates the minimum to an empty raft", () => {
    const raft = raftOf([]);
    expect(ensureSeaworthy(raft)).toEqual(["barrel", "doorDeck", "lobber"]);
    expect(validateParts(raft.parts)).toBeNull();
  });

  it("adds barrels when a donation makes the raft heavy", () => {
    const raft = raftOf([
      ["barrel", 4, 0],
      ["wardrobe", 4, 1],
      ["wardrobe", 4, 3],
      ["doorDeck", 5, 2],
      ["doorDeck", 5, 3],
    ]);
    expect(validateParts(raft.parts)).toBeNull();
    const donated = ensureSeaworthy(raft);
    expect(donated).toContain("lobber");
    expect(donated).toContain("barrel");
    expect(validateParts(raft.parts)).toBeNull();
  });

  it("starts over when a raft is beyond help", () => {
    const raft = raftOf([
      ["barrel", 0, 0],
      ["doorDeck", 0, 1],
      ["lobber", 7, 4],
    ]);
    expect(ensureSeaworthy(raft)).toHaveLength(STARTING_RAFT.length);
    expect(validateParts(raft.parts)).toBeNull();
  });
});

describe("raft and world coordinates", () => {
  it("puts the middle of the bottom edge at the frame position", () => {
    const frame = { x: 300, y: 560, scale: 0.75, tiltRad: 0 };
    expect(raftToWorld(frame, 5 * CELL, 0, { x: 0, y: 0 })).toEqual({ x: 300, y: 560 });
    expect(raftToWorld(frame, 0, -CELL, { x: 0, y: 0 })).toEqual({ x: 60, y: 512 });
  });

  it("round-trips through a tilted, scaled frame", () => {
    const frame = { x: 640, y: 560, scale: 0.6, tiltRad: 0.21 };
    const world = raftToWorld(frame, 123, -210, { x: 0, y: 0 });
    const local = worldToRaft(frame, world.x, world.y, { x: 0, y: 0 });
    expect(local.x).toBeCloseTo(123);
    expect(local.y).toBeCloseTo(-210);
  });
});
