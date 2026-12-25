import { describe, expect, it } from "vitest";
import {
  CREW_GRIT,
  CREW_SOGGY_SEC,
  FISHING_SEC,
  JOB_UNMET_SEC,
  MEAL_GALLEY,
  MEAL_RAW,
  PARTS,
  START_CHEER,
} from "../config.ts";
import { NAV_COLS, STEP_SEC } from "../contracts.ts";
import type {
  CrewMember,
  GameState,
  JobId,
  JobReasonCode,
  SimEvent,
  SpeciesId,
  TraitId,
} from "../contracts.ts";
import {
  TRAIT_TEXT,
  changeCheer,
  createCrewMember,
  crewFace,
  dazeCrew,
  soakCrew,
  stepCrew,
  wakeCrew,
  workSpeed,
} from "./crew.ts";
import { chooseJob, collectJobSlots, formatJobReason, scoreSlot } from "./jobs.ts";
import type { JobContext, JobSlot } from "./jobs.ts";
import {
  computeNavField,
  createNavField,
  getNavGrid,
  navCell,
  nearestFreeCell,
  nearestSafeCell,
  walkerOrigin,
} from "./nav.ts";
import { createPose, visitNode } from "./poses.ts";
import { damagePart, partAt, placePart } from "./raft.ts";
import { applyCommand, createGameState } from "./voyage.ts";

function atSea(kind: "sailing" | "fight" = "fight"): GameState {
  const state = createGameState(3, "blustery");
  const out: SimEvent[] = [];
  applyCommand(state, { type: "newRun", seed: 3, difficulty: "blustery" }, out);
  if (kind === "sailing") {
    applyCommand(state, { type: "castOff" }, out);
    applyCommand(state, { type: "chooseNode", index: 0 }, out);
  } else {
    visitNode(state, 0, { kind: "fight", danger: 1, rival: "gulls", oddity: null }, out);
  }
  state.run.crew = [
    member(state, 1, "puffin", "superstitious"),
    member(state, 2, "crab", "superstitious"),
  ];
  return state;
}

function member(state: GameState, id: number, species: SpeciesId, trait: TraitId): CrewMember {
  const crew = createCrewMember(id, `Crew ${String(id)}`, species, trait, navCell(4, 2));
  crew.walker.navVersion = getNavGrid(state.run.raft).version;
  crew.thinkSec = id * 0.05;
  return crew;
}

function only(state: GameState): CrewMember {
  const [first] = state.run.crew;
  if (!first) {
    throw new Error("no crew");
  }
  state.run.crew.length = 1;
  return first;
}

function tick(state: GameState, seconds: number, out: SimEvent[] = []): SimEvent[] {
  for (let i = 0; i < Math.round(seconds / STEP_SEC); i += 1) {
    state.phaseSec += STEP_SEC;
    state.run.elapsedSec += STEP_SEC;
    stepCrew(state, STEP_SEC, out);
  }
  return out;
}

function contextOf(state: GameState, captainPartId = -1): JobContext {
  return {
    run: state.run,
    phase: state.phase,
    nav: getNavGrid(state.run.raft),
    duel: state.duel,
    captainPartId,
    captainHurt: false,
  };
}

function slotKeys(state: GameState, captainPartId = -1): string[] {
  const slots: JobSlot[] = [];
  collectJobSlots(contextOf(state, captainPartId), slots);
  return slots.map((slot) => slot.slotKey);
}

describe("job slots", () => {
  it("offers only what needs doing, once each", () => {
    const state = atSea();
    const gun = partAt(state.run.raft, 6, 2);
    const float = partAt(state.run.raft, 5, 0);
    const lead = only(state);
    if (!gun || !float) {
      throw new Error("bad raft");
    }
    expect(slotKeys(state)).toEqual([`guns:${String(gun.id)}`]);
    expect(slotKeys(state, gun.id)).toEqual([]);
    gun.jamSec = 3;
    state.run.water = 20;
    lead.belly = 30;
    lead.cheer = 40;
    damagePart(state.run.raft, float.id, 999, []);
    expect(slotKeys(state)).toEqual([
      `patch:${String(float.id)}`,
      "bail:a",
      "bail:b",
      "eat:self1",
      "sing",
    ]);
    placePart(state.run.raft, "galley", 4, 2);
    placePart(state.run.raft, "manglePump", 5, 2);
    const keys = slotKeys(state);
    expect(keys.filter((key) => key.startsWith("bail:"))).toHaveLength(3);
    expect(keys.some((key) => key === "eat:self1")).toBe(false);
    state.run.grub = 0;
    expect(slotKeys(state).some((key) => key.startsWith("eat"))).toBe(false);
  });

  it("offers sails at sea and boarders in a fight", () => {
    const sailing = atSea("sailing");
    const sail = placePart(sailing.run.raft, "bedsheetSail", 4, 2);
    expect(slotKeys(sailing)).toEqual([`sails:${String(sail.id)}`]);
    const boarded = createPose("boarders");
    expect(slotKeys(boarded).filter((key) => key.startsWith("bash:"))).toHaveLength(6);
  });

  it("reuses its slot objects but never another caller's", () => {
    const state = atSea();
    const first: JobSlot[] = [];
    const second: JobSlot[] = [];
    collectJobSlots(contextOf(state), first);
    const [slot] = first;
    collectJobSlots(contextOf(state), first);
    collectJobSlots(contextOf(state), second);
    expect(first[0]).toBe(slot);
    expect(second[0]).not.toBe(slot);
  });
});

describe("choosing a job", () => {
  const state = atSea();
  const field = createNavField();
  computeNavField(getNavGrid(state.run.raft), navCell(4, 2), field);

  function slot(job: Exclude<JobId, "idle">, base: number, urgency = 0, cell = 0): JobSlot {
    return {
      job,
      slotKey: job,
      partId: 1,
      cell: cell || navCell(5, 2),
      base,
      urgency,
      reason: { code: "gunsReady", value: 0 },
      crewId: -1,
    };
  }

  it("scores by base, urgency, whistle, aptitude and distance", () => {
    const puffin = member(state, 1, "puffin", "superstitious");
    expect(scoreSlot(puffin, slot("guns", 50, 10), "steady", 3)).toBe(60 * 1.5 - 6);
    expect(scoreSlot(puffin, slot("guns", 50), "allHands", 0)).toBe(150);
    expect(scoreSlot(puffin, slot("bail", 0, 40), "shipshape", 0)).toBe(80);
  });

  it("goes idle rather than do something worthless, unreachable or taken", () => {
    const crab = member(state, 1, "crab", "superstitious");
    const none = new Set<string>();
    expect(chooseJob(crab, [], none, field, "steady").job).toBe("idle");
    expect(chooseJob(crab, [slot("bail", 0, 1)], none, field, "steady").job).toBe("idle");
    const nowhere = slot("guns", 50, 0, navCell(9, 5));
    expect(chooseJob(crab, [nowhere], none, field, "steady").job).toBe("idle");
    expect(chooseJob(crab, [slot("guns", 50)], new Set(["guns"]), field, "steady").job).toBe(
      "idle",
    );
    const private_ = { ...slot("eat", 0, 60), crewId: 9 };
    expect(chooseJob(crab, [private_], none, field, "steady").job).toBe("idle");
  });

  it("sticks with a job unless something is clearly better", () => {
    const toad = member(state, 1, "toad", "superstitious");
    const none = new Set<string>();
    const guns = slot("guns", 50);
    toad.assignment = chooseJob(toad, [guns], none, field, "steady");
    toad.assignment.heldSec = 1;
    const urgent = slot("patch", 40, 60);
    expect(chooseJob(toad, [guns, urgent], none, field, "steady").job).toBe("guns");
    toad.assignment.heldSec = 3;
    expect(chooseJob(toad, [guns, urgent], none, field, "steady").job).toBe("patch");
    const slightlyBetter = slot("patch", 55);
    const kept = chooseJob(toad, [guns, slightlyBetter], none, field, "steady");
    expect(kept.job).toBe("guns");
    expect(kept.heldSec).toBe(3);
  });

  it("credits the whistle when the whistle made the difference", () => {
    const toad = member(state, 1, "toad", "superstitious");
    const slots = [slot("guns", 50), slot("patch", 40)];
    const choice = chooseJob(toad, slots, new Set(), field, "shipshape");
    expect(choice.job).toBe("patch");
    expect(choice.reason.code).toBe("whistle");
    expect(chooseJob(toad, slots, new Set(), field, "allHands").reason.code).toBe("gunsReady");
  });

  it("explains every job in under 48 characters", () => {
    const jobs: JobId[] = ["guns", "patch", "bail", "bash", "sails", "eat", "sing", "idle"];
    const codes: JobReasonCode[] = [
      "gunsReady",
      "enemyWavering",
      "partHurt",
      "floatHoled",
      "waterHigh",
      "waterSafety",
      "boarders",
      "captainHit",
      "sailing",
      "hungry",
      "glum",
      "whistle",
      "nothingToDo",
    ];
    for (const job of jobs) {
      for (const code of codes) {
        const text = formatJobReason(job, { code, value: 100 });
        expect(text.length).toBeGreaterThan(10);
        expect(text.length).toBeLessThan(48);
      }
    }
    expect(formatJobReason("bail", { code: "waterHigh", value: 62.4 })).toBe(
      "Bailing: the water is at 62",
    );
  });
});

describe("moods and speed", () => {
  it("changes cheer with a cause, inside 0 to 100", () => {
    const crew = createCrewMember(1, "Pim", "otter", "superstitious", 0);
    const out: SimEvent[] = [];
    changeCheer(crew, 90, "cake", out);
    expect(crew.cheer).toBe(100);
    changeCheer(crew, 5, "more cake", out);
    changeCheer(crew, -300, "no cake", out);
    expect(crew.cheer).toBe(0);
    expect(out).toHaveLength(2);
    const friend = createCrewMember(2, "Dollop", "otter", "turnipFriend", 0);
    changeCheer(friend, -50, "rain", out);
    expect(friend.cheer).toBe(START_CHEER);
    expect(out).toHaveLength(2);
  });

  it("combines aptitude, mood, hunger and bossiness", () => {
    const crew = createCrewMember(1, "Pim", "crab", "thinksItsCaptain", navCell(3, 2));
    const near = navCell(4, 2);
    expect(workSpeed(crew, "patch", near)).toBe(1.5);
    expect(workSpeed(crew, "bail", near)).toBe(1);
    expect(workSpeed(crew, "bail", navCell(9, 2))).toBeCloseTo(1.1);
    crew.cheer = 80;
    expect(workSpeed(crew, "bail", near)).toBeCloseTo(1.1);
    crew.cheer = 10;
    crew.belly = 0;
    expect(workSpeed(crew, "bail", near)).toBeCloseTo(0.48);
  });

  it("wears its troubles on its face", () => {
    const crew = createCrewMember(1, "Pim", "crab", "superstitious", 0);
    expect(crewFace(crew)).toBe("fine");
    crew.cheer = 10;
    expect(crewFace(crew)).toBe("glum");
    crew.belly = 10;
    expect(crewFace(crew)).toBe("hungry");
    crew.dizzySec = 1;
    expect(crewFace(crew)).toBe("dizzy");
    expect(Object.keys(TRAIT_TEXT)).toHaveLength(6);
  });
});

describe("a crew at work", () => {
  it("walks to a hole, mends it, and moves on", () => {
    const state = atSea();
    const float = partAt(state.run.raft, 5, 0);
    damagePart(state.run.raft, float?.id ?? 0, 999, []);
    const out = tick(state, 6);
    expect(float?.holed).toBe(false);
    expect(float?.hp).toBeCloseTo(18);
    expect(out.some((event) => event.type === "patchTick" && !event.byCaptain)).toBe(true);
    expect(out.some((event) => event.type === "jobChanged" && event.job === "patch")).toBe(true);
  });

  it("bails, faster with a pump", () => {
    const plain = atSea("sailing");
    const pumped = atSea("sailing");
    placePart(pumped.run.raft, "manglePump", 5, 2);
    for (const state of [plain, pumped]) {
      only(state);
      state.run.water = 40;
      tick(state, 6);
    }
    expect(plain.run.water).toBeLessThan(34);
    expect(pumped.run.water).toBeLessThan(plain.run.water - 6);
  });

  it("eats raw, or better from a galley", () => {
    for (const [galley, meal] of [
      [false, MEAL_RAW],
      [true, MEAL_GALLEY],
    ] as const) {
      const state = atSea("sailing");
      const crew = only(state);
      if (galley) {
        placePart(state.run.raft, "galley", 5, 2);
      }
      crew.belly = 10;
      const out = tick(state, 4);
      expect(out.some((event) => event.type === "ate")).toBe(true);
      expect(crew.belly).toBeGreaterThan(8 + meal - 1);
      expect(state.run.grub).toBe(11);
      expect(state.run.tally.mealsEaten).toBe(1);
    }
  });

  it("sings itself and its neighbours happier", () => {
    const state = atSea("sailing");
    const [glum, listener] = state.run.crew;
    if (!glum || !listener) {
      throw new Error("no crew");
    }
    glum.cheer = 20;
    const out = tick(state, 5);
    expect(glum.cheer).toBe(26);
    expect(listener.cheer).toBe(START_CHEER + 2);
    expect(out.some((e) => e.type === "cheerChanged" && e.cause.endsWith("singing"))).toBe(true);
  });

  it("fishes when idle with an empty larder, and grumbles on an empty belly", () => {
    const state = atSea("sailing");
    const crew = only(state);
    state.run.grub = 0;
    crew.belly = 90;
    const out = tick(state, FISHING_SEC + 1);
    expect(state.run.grub).toBe(1);
    expect(out.some((event) => event.type === "gained" && event.grub === 1)).toBe(true);
    crew.belly = 0;
    state.run.grub = 0;
    const cheer = crew.cheer;
    tick(state, 10);
    expect(crew.cheer).toBeLessThan(cheer);
  });

  it("only gets hungry when it is not aboard", () => {
    const state = atSea();
    state.phase = "brawl";
    const crew = only(state);
    const { cell } = crew.walker;
    tick(state, 10);
    expect(crew.belly).toBeCloseTo(77);
    expect(crew.walker.cell).toBe(cell);
    expect(crew.assignment.job).toBe("idle");
  });

  it("goes overboard, comes back steady, and is sulky about it", () => {
    const state = atSea();
    const crew = only(state);
    crew.grit = 0;
    const out: SimEvent[] = [];
    soakCrew(state, crew, out);
    soakCrew(state, crew, out);
    expect(out.filter((event) => event.type === "wentSoggy")).toHaveLength(1);
    expect(crew.cheer).toBe(START_CHEER - 8);
    dazeCrew(crew, 2, out);
    expect(crew.dizzySec).toBe(0);
    tick(state, CREW_SOGGY_SEC + 0.1, out);
    expect(crew.soggySec).toBe(0);
    expect(crew.grit).toBe(CREW_GRIT);
    expect(out.some((event) => event.type === "fishedOut")).toBe(true);
  });

  it("drops everything while dizzy", () => {
    const state = atSea();
    const crew = only(state);
    tick(state, 3);
    expect(crew.assignment.job).toBe("guns");
    dazeCrew(crew, 2, []);
    expect(crew.assignment.job).toBe("idle");
    tick(state, 1);
    expect(crew.assignment.job).toBe("idle");
    tick(state, 2);
    expect(crew.assignment.job).toBe("guns");
  });

  it("answers a whistle within half a second", () => {
    const state = atSea();
    tick(state, 3);
    state.run.water = 30;
    state.run.whistle = "shipshape";
    wakeCrew(state.run.crew);
    tick(state, 0.5);
    expect(state.run.crew.some((crew) => crew.assignment.job === "bail")).toBe(true);
  });

  it("always bails at 70 water, whatever was whistled, until 55", () => {
    const state = atSea();
    state.run.whistle = "allHands";
    const crew = only(state);
    tick(state, 3);
    expect(crew.assignment.job).toBe("guns");
    state.run.water = 80;
    tick(state, 0.1);
    expect(crew.assignment.job).toBe("bail");
    expect(crew.assignment.reason.code).toBe("waterSafety");
    while (state.run.water > 56) {
      tick(state, 0.1);
      expect(crew.assignment.job).toBe("bail");
    }
    state.run.water = 50;
    tick(state, 1);
    expect(crew.assignment.job).toBe("guns");
    soakCrew(state, crew, []);
    state.run.water = 80;
    tick(state, 0.5);
    expect(crew.assignment.job).toBe("idle");
  });

  it("reports work nobody has a paw for", () => {
    const state = atSea();
    const [, , ...rest] = state.run.raft.parts;
    placePart(state.run.raft, "lobber", 5, 2);
    placePart(state.run.raft, "lobber", 4, 2);
    expect(rest.length).toBeGreaterThan(0);
    tick(state, JOB_UNMET_SEC + 2);
    expect(state.unmetJob).toBe("guns");
    state.run.crew.push(member(state, 3, "otter", "superstitious"));
    tick(state, 2);
    expect(state.unmetJob).toBeNull();
  });
});

describe("crew with nothing to do", () => {
  function cells(state: GameState): number[] {
    return state.run.crew.map((crew) => walkerOrigin(crew.walker));
  }

  it("starts every phase spread over the decks, clear of the captain", () => {
    const state = createGameState(3, "blustery");
    applyCommand(state, { type: "newRun", seed: 3, difficulty: "blustery" }, []);
    const nav = getNavGrid(state.run.raft);
    const taken = [state.captain.walker.cell, ...cells(state)];
    expect(new Set(taken).size).toBe(taken.length);
    for (const cell of cells(state)) {
      expect(nav.stand[cell]).toBe(1);
      expect(nav.solid[cell - NAV_COLS]).toBe(1);
    }
  });

  it("walks apart when idle in one cell, the same way every time, and then stays put", () => {
    const places = [0, 1].map(() => {
      const state = atSea("sailing");
      const wardrobe = navCell(3, 3);
      state.run.crew = (["puffin", "crab", "toad", "otter", "hedgehog"] as const).map(
        (species, i) => member(state, i + 1, species, "superstitious"),
      );
      for (const crew of state.run.crew) {
        crew.walker.cell = wardrobe;
      }
      tick(state, 8);
      expect(state.run.crew.every((crew) => crew.assignment.job === "idle")).toBe(true);
      const settled = cells(state);
      expect(new Set(settled).size).toBe(5);
      tick(state, 5);
      expect(cells(state)).toEqual(settled);
      return settled;
    });
    expect(places[0]).toEqual(places[1]);
  });

  it("shares a cell only when there is nowhere else", () => {
    const state = atSea("sailing");
    const nav = getNavGrid(state.run.raft);
    const everywhere = new Set(Array.from({ length: nav.stand.length }, (_, cell) => cell));
    expect(nearestFreeCell(nav, nav.anchor, everywhere)).toBe(nearestSafeCell(nav, nav.anchor));
  });
});

describe("part blurbs", () => {
  it("fit the build card and say what a sail is for", () => {
    for (const spec of Object.values(PARTS)) {
      expect(spec.blurb.length).toBeLessThanOrEqual(26);
    }
    expect(PARTS.bedsheetSail.blurb).toMatch(/speed/);
  });
});
