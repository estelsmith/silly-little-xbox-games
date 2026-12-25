import {
  Actor,
  type ExcaliburGraphicsContext,
  type Graphic,
  GraphicsComponent,
  Label,
  Scene,
} from "excalibur";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installCanvasMock } from "../../../../tests/helpers/canvasMock.ts";
import { clearTidewrackArt } from "../art/artRegistry.ts";
import { DIG_BELL_SEC, DIG_SEC, DIG_WORLD_W, SWING_SEC } from "../config.ts";
import type { CaptainIntent, GameState, Point, SimEvent } from "../contracts.ts";
import { CELL, VIEW_W } from "../contracts.ts";
import { digGroundY } from "../simulation/dig.ts";
import { partWorld } from "../simulation/frames.ts";
import { createPose, POSE_IDS, visitNode } from "../simulation/poses.ts";
import { stepGame } from "../simulation/voyage.ts";
import { ARC_DOTS, secondsToFall } from "./aimArc.ts";
import { digScroll, moundX } from "./digView.ts";
import { FloatingTexts, SpritePool } from "./entityPools.ts";
import { MeterBatch } from "./meterBatch.ts";
import { RaftView } from "./raftView.ts";
import { ScrapBatch } from "./scrapBatch.ts";
import { BRAWL_SWELL, sceneryFor, tideDrop } from "./seaView.ts";
import { ViewClock } from "./viewClock.ts";
import { WorldView } from "./worldView.ts";

const FRAME = 1 / 60;
const STILL: CaptainIntent = {
  moveX: 0,
  moveY: 0,
  aimDeg: null,
  usePressed: false,
  workHeld: false,
  workPressed: false,
  specialPressed: false,
  hopPressed: false,
  backHeld: false,
  fireHeld: false,
  firePressed: false,
};

let restoreCanvas: () => void;

beforeEach(() => {
  restoreCanvas = installCanvasMock();
});

afterEach(() => {
  vi.restoreAllMocks();
  clearTidewrackArt();
  restoreCanvas();
});

function createWorld(): { scene: Scene; world: WorldView } {
  const scene = new Scene();
  const world = new WorldView(scene);
  world.build();
  return { scene, world };
}

/** Every actor of a scene, children included, each once. */
function everyone(scene: Scene): Actor[] {
  const all = new Set<Actor>();
  for (const actor of scene.actors) {
    all.add(actor);
    for (const child of actor.children) {
      if (child instanceof Actor) {
        all.add(child);
      }
    }
  }
  return [...all];
}

function named(scene: Scene, name: string): Actor {
  const actor = everyone(scene).find((item) => item.name === `tidewrack-${name}`);
  if (!actor) {
    throw new Error(`no actor called ${name}`);
  }
  return actor;
}

function play(
  world: WorldView,
  state: GameState,
  frames: number,
  intent: Partial<CaptainIntent> = {},
): void {
  const events: SimEvent[] = [];
  for (let i = 0; i < frames; i += 1) {
    events.length = 0;
    stepGame(state, { ...STILL, ...intent }, FRAME, events);
    world.handleEvents(events, state);
    world.sync(state, FRAME);
  }
}

function present<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error("expected a value");
  }
  return value;
}

/** Stands in for the renderer. Counts what is drawn and checks save and restore pair up. */
function fakeContext(): {
  ctx: ExcaliburGraphicsContext;
  drawn: () => number;
  depth: () => number;
} {
  let drawn = 0;
  let depth = 0;
  const draw = (): void => {
    drawn += 1;
  };
  const ctx = {
    opacity: 1,
    save: () => {
      depth += 1;
    },
    restore: () => {
      depth -= 1;
    },
    drawLine: draw,
    drawCircle: draw,
    drawRectangle: draw,
    drawImage: draw,
  };
  return {
    ctx: ctx as unknown as ExcaliburGraphicsContext,
    drawn: () => drawn,
    depth: () => depth,
  };
}

describe("WorldView", () => {
  it.each(POSE_IDS)("draws the %s pose without making actors or touching the state", (pose) => {
    const { scene, world } = createWorld();
    const state = createPose(pose);
    const before = JSON.stringify(state);
    const actors = everyone(scene).length;

    world.sync(state, FRAME);
    world.sync(state, FRAME);

    expect(JSON.stringify(state)).toBe(before);
    expect(everyone(scene)).toHaveLength(actors);
    expect(world.getCounts().actors).toBe(actors);
    expect(world.getCounts().parts).toBe(state.run.raft.parts.length);
  });

  it.each(["boarders", "brawl", "dig", "sailing", "finale1"] as const)(
    "keeps its pools at a fixed size through 600 frames of %s",
    (pose) => {
      const { scene, world } = createWorld();
      const state = createPose(pose);
      const actors = everyone(scene).length;
      play(world, state, 600, { workHeld: true, fireHeld: true });
      expect(everyone(scene)).toHaveLength(actors);
      expect(world.getCounts().scraps).toBeLessThanOrEqual(80);
      expect(world.getCounts().texts).toBeLessThanOrEqual(12);
    },
  );

  it("shows every boarder, target and shot the simulation has", () => {
    const { world } = createWorld();
    const state = createPose("boarders");
    world.sync(state, FRAME);
    const duel = present(state.duel);
    expect(world.getCounts()).toMatchObject({
      boarders: duel.boarders.filter((boarder) => boarder.active).length,
      crew: state.run.crew.length,
      captain: 1,
      targets: duel.targets.filter((target) => target.kind !== "hull").length,
      shots: duel.shots.filter((shot) => shot.active).length,
    });
  });

  it("only changes a picture when the picture is different", () => {
    const { world } = createWorld();
    const state = createPose("boarders");
    world.sync(state, FRAME);
    const wasted: Graphic[] = [];
    const original = Reflect.get(GraphicsComponent.prototype, "use") as (
      this: GraphicsComponent,
      art: Graphic,
    ) => Graphic;
    const use = vi.spyOn(GraphicsComponent.prototype, "use");
    use.mockImplementation(function (this: GraphicsComponent, art) {
      if (this.current === art) {
        wasted.push(art);
      }
      return original.call(this, art as Graphic);
    });

    play(world, state, 120);
    expect(use).toHaveBeenCalled();
    expect(wasted).toHaveLength(0);

    world.setFixedClock(2);
    world.sync(state, FRAME);
    use.mockClear();
    world.sync(state, FRAME);
    expect(use).not.toHaveBeenCalled();
  });

  it("gives everything it draws by hand explicit bounds, and draws it in balance", () => {
    const { scene, world } = createWorld();
    const state = createPose("dig");
    play(world, state, 30);
    world.sync(createPose("fight"), FRAME);
    const drawers = everyone(scene).filter((actor) => actor.graphics.onPostDraw !== null);
    expect(drawers.length).toBeGreaterThanOrEqual(8);
    for (const actor of drawers) {
      const { width, height } = actor.graphics.localBounds;
      expect(width, actor.name).toBeGreaterThan(0);
      expect(height, actor.name).toBeGreaterThan(0);
      const fake = fakeContext();
      actor.graphics.onPostDraw?.(fake.ctx, 16);
      actor.graphics.onPostDraw?.(fake.ctx, 16);
      expect(fake.depth(), actor.name).toBe(0);
    }
  });

  it("dots the path of the gun the captain is holding", () => {
    const { scene, world } = createWorld();
    const state = createPose("fight");
    world.sync(state, FRAME);
    expect(state.captain.stationPartId).toBeGreaterThanOrEqual(0);
    expect(world.getCounts().arcDots).toBe(ARC_DOTS);
    const fake = fakeContext();
    named(scene, "aim-arc").graphics.onPostDraw?.(fake.ctx, 16);
    expect(fake.drawn()).toBe(ARC_DOTS);

    state.captain.stationPartId = -1;
    world.sync(state, FRAME);
    expect(world.getCounts().arcDots).toBe(0);
  });

  it("keeps swimmers' heads above the front wave", () => {
    const { scene, world } = createWorld();
    const state = createPose("boarders");
    state.captain.soggySec = 2;
    world.setFixedClock(2);
    world.sync(state, 0);
    const captain = named(scene, "captain-0");
    const feet = captain.globalPos.y;
    const wave = named(scene, "waveFront-a").pos.y;
    expect(feet).toBeGreaterThan(wave);
    expect(feet - wave).toBeLessThan(48);
    expect(captain.z).toBeLessThan(named(scene, "waveFront-a").z);
  });

  it("raises a ladle only while the captain swings one", () => {
    const { scene, world } = createWorld();
    const state = createPose("boarders");
    world.sync(state, FRAME);
    expect(named(scene, "ladle").graphics.isVisible).toBe(false);
    state.captain.work = "swing";
    state.captain.swingSec = SWING_SEC / 2;
    world.sync(state, FRAME);
    expect(named(scene, "ladle").graphics.isVisible).toBe(true);
  });

  it("keeps the captain in front of a brawl, and stands the crowd in a queue", () => {
    const { scene, world } = createWorld();
    const state = createPose("brawl");
    const brawl = present(state.brawl);
    const mine = brawl.fighters.filter((fighter) => fighter.side === "ours");
    expect(mine.length).toBeGreaterThan(2);
    for (const fighter of brawl.fighters) {
      fighter.x = fighter.side === "ours" ? 600 : 640;
    }
    for (let i = 0; i < 60; i += 1) {
      world.sync(state, FRAME);
    }
    const friends = everyone(scene).filter(
      ({ name, graphics }) => name.startsWith("tidewrack-friend") && graphics.isVisible,
    );
    const front = Math.max(...friends.map(({ z }) => z));
    expect(friends.filter(({ z }) => z === front)).toHaveLength(1);
    const spots = friends.map(({ pos }) => pos.x).sort((a, b) => a - b);
    // The captain may share a spot with the first in the queue. Nobody else shares one.
    const gaps = spots.slice(1).map((x, index) => x - (spots[index] ?? 0));
    expect(gaps.filter((gap) => gap < 10).length).toBeLessThanOrEqual(1);
  });

  it("drops the mill onto broken stilts after the first finale stage", () => {
    const { scene, world } = createWorld();
    world.setFixedClock(2);
    world.sync(createPose("finale1"), 0);
    const high = named(scene, "rival-hull").pos.y;
    expect(named(scene, "stump-0").graphics.isVisible).toBe(false);
    world.sync(createPose("finale2"), 0);
    expect(named(scene, "rival-hull").pos.y).toBeGreaterThan(high);
    expect(named(scene, "stump-2").graphics.isVisible).toBe(true);
    expect(named(scene, "hester").graphics.isVisible).toBe(true);
  });

  it("darkens the scene while dimmed and blows wind lines in a gust", () => {
    const { scene, world } = createWorld();
    const state = createPose("fight");
    const duel = present(state.duel);
    duel.dimSec = 3;
    world.setFixedClock(1);
    world.sync(state, 0);
    expect(named(scene, "dim").graphics.opacity).toBe(0.5);
    expect(world.getCounts().markers).toBe(0);

    state.run.columnIndex = 6;
    duel.dimSec = 0;
    duel.gustSec = 1;
    world.sync(state, 0);
    expect(named(scene, "dim").graphics.isVisible).toBe(false);
    expect(named(scene, "gust").graphics.isVisible).toBe(true);
    const fake = fakeContext();
    named(scene, "gust").graphics.onPostDraw?.(fake.ctx, 16);
    expect(fake.drawn()).toBeGreaterThan(10);
  });

  it("puts away everything of a phase when the next one starts", () => {
    const { world } = createWorld();
    world.sync(createPose("dig"), FRAME);
    expect(world.getCounts().island).toBeGreaterThan(0);
    world.sync(createPose("brawl"), FRAME);
    expect(world.getCounts()).toMatchObject({ island: 0, shots: 0, targets: 0 });
    expect(world.getCounts().fighters).toBeGreaterThan(2);
    world.sync(createPose("harbour"), FRAME);
    expect(world.getCounts()).toMatchObject({ fighters: 0, guests: 3 });
    world.sync(createPose("won"), FRAME);
    expect(world.getCounts()).toMatchObject({ crew: 0, captain: 0 });
  });

  it.each(["wardrobeGuest", "gooseToll", "lonelyKeeper", "notBees"] as const)(
    "floats the %s oddity up beside the raft",
    (oddity) => {
      const { scene, world } = createWorld();
      const state = createPose("title");
      visitNode(state, 0, { kind: "oddity", danger: 1, rival: null, oddity }, []);
      world.sync(state, FRAME);
      expect(named(scene, "oddity").graphics.isVisible).toBe(true);
      expect(named(scene, "oddity-perch").graphics.isVisible).toBe(oddity === "gooseToll");
    },
  );

  it("can be disposed and built again, leaving the scene empty in between", () => {
    const { scene, world } = createWorld();
    const state = createPose("fight");
    world.sync(state, FRAME);
    const counts = world.getCounts();
    const old = everyone(scene);

    world.dispose();
    world.dispose();
    expect(scene.actors).toHaveLength(0);
    expect(world.getCounts()).toEqual({ actors: 0 });
    for (const actor of old) {
      expect(actor.graphics.onPostDraw ?? null, actor.name).toBeNull();
      if (!(actor instanceof Label)) {
        expect(actor.graphics.current, actor.name).toBeUndefined();
      }
    }
    // Late calls after disposal are harmless.
    world.sync(state, FRAME);
    world.handleEvents([{ type: "pullFilled" }], state);
    clearTidewrackArt();

    world.build();
    world.build();
    world.sync(state, FRAME);
    expect(world.getCounts()).toEqual(counts);
  });

  it("leaves other people's actors alone", () => {
    const scene = new Scene();
    const guest = new Actor({ name: "hud" });
    scene.add(guest);
    const world = new WorldView(scene);
    world.build();
    world.dispose();
    expect(scene.actors).toEqual([guest]);
  });
});

describe("world events", () => {
  const part = (state: GameState): number => present(state.run.raft.parts[0]).id;
  const cases: readonly [string, (state: GameState) => SimEvent][] = [
    ["shotFired", () => ({ type: "shotFired", owner: "rival", heavy: true, x: 800, y: 380 })],
    ...(["wood", "piano", "rival", "water"] as const).map((surface): [string, () => SimEvent] => [
      `shotLanded on ${surface}`,
      () => ({ type: "shotLanded", surface, heavy: true, damage: 12, x: 400, y: 500 }),
    ]),
    ...(["removed", "holed", "sealed", "wrecked", "destroyed"] as const).map(
      (change): [string, (state: GameState) => SimEvent] => [
        `partChanged: ${change}`,
        (state) => ({ type: "partChanged", partId: part(state), kind: "barrel", change }),
      ],
    ),
    ["patchTick", (state) => ({ type: "patchTick", partId: part(state), byCaptain: true })],
    ["gunJammed", (state) => ({ type: "gunJammed", partId: part(state) })],
    ["ate", (state) => ({ type: "ate", crewId: present(state.run.crew[0]).id })],
    ["wentSoggy", () => ({ type: "wentSoggy", crewId: 1, x: 300, y: 540 })],
    ["popped", () => ({ type: "popped", x: 300, y: 400 })],
    ["hookCaught", () => ({ type: "hookCaught", x: 700, y: 540 })],
    ["hookMissed", () => ({ type: "hookMissed", x: 700, y: 540 })],
    ["blow", () => ({ type: "blow", heavy: true, x: 300, y: 460, knockedOut: true })],
    ["splash", () => ({ type: "splash", x: 300, y: 540 })],
    ["boardersIncoming", () => ({ type: "boardersIncoming", count: 2 })],
    ["finaleStage", () => ({ type: "finaleStage", stage: 1 })],
    ["pullFilled", () => ({ type: "pullFilled" })],
  ];

  it.each(cases)("throws scraps for %s", (_name, make) => {
    const { world } = createWorld();
    const state = createPose("fight");
    world.sync(state, FRAME);
    world.handleEvents([make(state)], state);
    expect(world.getCounts().scraps).toBeGreaterThan(0);
  });

  it("writes damage, gains and chests in the air, and lets them go", () => {
    const { scene, world } = createWorld();
    const state = createPose("dig");
    world.sync(state, FRAME);
    const spot = present(state.dig?.spots[0]);
    world.handleEvents(
      [
        { type: "chestDug", good: true, x: spot.x },
        { type: "gained", pips: -1, scrap: 4, grub: 0, cause: "test" },
        { type: "gained", pips: 0, scrap: 0, grub: 0, cause: "nothing" },
      ],
      state,
    );
    const words = everyone(scene)
      .filter((actor): actor is Label => actor instanceof Label && actor.graphics.isVisible)
      .map((label) => label.text);
    expect(words).toEqual(["A chest!", "-1 pip  +4 scrap"]);
    for (let i = 0; i < 100; i += 1) {
      world.sync(state, FRAME);
    }
    expect(world.getCounts()).toMatchObject({ texts: 0, scraps: 0 });
  });

  it("shows what a crew member is off to do, then forgets it", () => {
    const { world } = createWorld();
    const state = createPose("fight");
    world.sync(state, FRAME);
    const member = present(state.run.crew.find((item) => item.soggySec <= 0));
    world.handleEvents(
      [
        { type: "jobChanged", crewId: member.id, job: "guns" },
        { type: "jobChanged", crewId: member.id, job: "patch" },
        { type: "jobChanged", crewId: 999, job: "idle" },
      ],
      state,
    );
    world.sync(state, FRAME);
    expect(world.getCounts().bubbles).toBe(1);
    world.handleEvents([{ type: "wentSoggy", crewId: member.id, x: 300, y: 540 }], state);
    world.sync(state, FRAME);
    expect(world.getCounts().bubbles).toBe(0);
  });

  it("shakes the camera within limits, not at all when switched off, and always settles", () => {
    const { scene, world } = createWorld();
    const state = createPose("fight");
    world.sync(state, FRAME);
    world.handleEvents([{ type: "pullFilled" }], state);
    let farthest = 0;
    for (let i = 0; i < 90; i += 1) {
      world.sync(state, FRAME);
      farthest = Math.max(farthest, Math.abs(scene.camera.pos.x - 640));
    }
    expect(farthest).toBeGreaterThan(1);
    expect(farthest).toBeLessThanOrEqual(6);
    expect(scene.camera.pos).toMatchObject({ x: 640, y: 360 });

    world.setMotion(false, false);
    world.handleEvents([{ type: "pullFilled" }], state);
    world.sync(state, FRAME);
    expect(scene.camera.pos).toMatchObject({ x: 640, y: 360 });
  });

  it("adds nothing loose while the clock is fixed", () => {
    const { world } = createWorld();
    const state = createPose("fight");
    world.setFixedClock(2);
    world.sync(state, FRAME);
    world.handleEvents([{ type: "pullFilled" }, { type: "splash", x: 1, y: 1 }], state);
    expect(world.getCounts()).toMatchObject({ scraps: 0, texts: 0 });
  });

  it("clears loose effects when the phase changes", () => {
    const { world } = createWorld();
    const state = createPose("fight");
    world.sync(state, FRAME);
    world.handleEvents([{ type: "pullFilled" }], state);
    world.handleEvents([{ type: "phaseChanged", from: "fight", to: "chart" }], state);
    expect(world.getCounts()).toMatchObject({ scraps: 0, texts: 0 });
  });
});

describe("raft and shore geometry", () => {
  it.each(["title", "fight", "harbour", "finale1"] as const)(
    "draws the parts of the %s raft where the simulation has them",
    (pose) => {
      const scene = new Scene();
      const raft = new RaftView(scene);
      const clock = new ViewClock();
      const state = createPose(pose);
      state.run.water = 0;
      state.overlay = "build"; // Level, and not bobbing.
      clock.fix(1);
      raft.sync(state, clock, 0);
      const seen: Point = { x: 0, y: 0 };
      const wanted: Point = { x: 0, y: 0 };
      for (const part of state.run.raft.parts) {
        expect(raft.partCentre(part.id, seen)).toBe(true);
        partWorld(state, part, wanted);
        expect(seen.x).toBeCloseTo(wanted.x, 5);
        expect(seen.y).toBeCloseTo(wanted.y, 5);
      }
      expect(raft.partCentre(-99, seen)).toBe(false);

      // The root actor's own transform agrees with the arithmetic.
      const first = present(state.run.raft.parts[0]);
      const sprite = present(raft.root.children[0]) as Actor;
      const corner = raft.toWorld(first.col * CELL, -first.row * CELL, { x: 0, y: 0 });
      expect(sprite.globalPos.x).toBeCloseTo(corner.x, 5);
      expect(sprite.globalPos.y).toBeCloseTo(corner.y, 5);
    },
  );

  it("scrolls the island with the captain, but not past its ends", () => {
    const dig = present(createPose("dig").dig);
    dig.captainX = 0;
    expect(digScroll(dig)).toBe(0);
    dig.captainX = DIG_WORLD_W / 2;
    expect(digScroll(dig)).toBe(DIG_WORLD_W / 2 - VIEW_W / 2);
    dig.captainX = DIG_WORLD_W;
    expect(digScroll(dig)).toBe(DIG_WORLD_W - VIEW_W);
  });

  it("stands mounds on the flat middle of their tile", () => {
    const dig = present(createPose("dig").dig);
    for (const spot of dig.spots) {
      const x = moundX(spot.x);
      expect(Math.abs(x - spot.x)).toBeLessThanOrEqual(CELL / 2);
      expect(digGroundY(dig, x - 8)).toBe(digGroundY(dig, x + 8));
    }
  });

  it("shows no sky between the far shore and the sea behind an island", () => {
    const { scene, world } = createWorld();
    const foot = (name: string): number => {
      const strip = named(scene, name);
      return strip.pos.y + (strip.graphics.current?.height ?? 0) * strip.scale.y;
    };
    world.setFixedClock(1);
    for (const pose of ["fight", "dig"] as const) {
      world.sync(createPose(pose), 0);
      const sea = named(scene, "waveBack-a");
      // The scoops between crests are the lowest the sea ever dips: 22 px into the strip.
      const scoop = sea.pos.y + 22 * sea.scale.y;
      expect(foot("hills-a"), pose).toBeGreaterThan(scoop);
      expect(foot("orchard-a"), pose).toBeGreaterThan(scoop);
    }
  });

  it("has a helper carry the haul overhead, where it hides nobody", () => {
    const { scene, world } = createWorld();
    const state = createPose("dig");
    const dig = present(state.dig);
    world.sync(state, 0);
    const chest = named(scene, "chest-0");
    const helper = named(scene, "helper-0");
    expect(chest.pos.x).toBe(helper.pos.x);
    expect(chest.pos.y).toBeLessThan(helper.pos.y - 52);
    expect(named(scene, "chest-1").pos.y).toBeLessThan(chest.pos.y);

    dig.helperX.length = 0;
    world.sync(state, 0);
    expect(chest.pos.x).toBe(dig.captainX - 46);
  });

  it("lifts the near wave over the underside of a rival's deck in a brawl", () => {
    const { scene, world } = createWorld();
    world.setFixedClock(1);
    world.sync(createPose("fight"), 0);
    const level = named(scene, "waveFront-a").pos.y;
    world.sync(createPose("brawl"), 0);
    expect(named(scene, "waveFront-a").pos.y).toBe(level - BRAWL_SWELL);
  });

  it("brings the tide in steadily", () => {
    let last = tideDrop(DIG_SEC);
    for (let left = DIG_SEC - 1; left >= 0; left -= 1) {
      const next = tideDrop(left);
      expect(next).toBeLessThan(last);
      last = next;
    }
    expect(tideDrop(DIG_BELL_SEC)).toBeCloseTo(tideDrop(DIG_BELL_SEC + 0.001), 1);
  });

  it("picks scenery from the harbour, the voyage, or the title", () => {
    expect(sceneryFor(createPose("title"))).toBe("pippin");
    expect(sceneryFor(createPose("finale1"))).toBe("finale");
    const state = createPose("fight");
    state.run.columnIndex = 7;
    expect(sceneryFor(state)).toBe("steps");
    const harbour = createPose("harbour");
    harbour.harbour = { ...present(harbour.harbour), region: 0 };
    expect(sceneryFor(harbour)).toBe("pippin");
  });
});

describe("pools and batches", () => {
  it("hands out a fixed number of sprites and parks the rest", () => {
    const pool = new SpritePool(new Scene(), "test", 2, 1);
    pool.begin();
    const first = pool.next();
    expect(pool.isStale(4)).toBe(true);
    expect(pool.isStale(4)).toBe(false);
    pool.next();
    expect(pool.next()).toBeNull();
    pool.end();
    expect(pool.active).toBe(2);

    pool.begin();
    expect(pool.next()).toBe(first);
    expect(pool.isStale(4)).toBe(false);
    pool.end();
    expect(pool.active).toBe(1);
    expect(pool.actors[1]?.graphics.isVisible).toBe(false);
    expect(pool.actors[1]?.pos.x).toBeLessThan(-5000);
    pool.hideAll();
    expect(pool.active).toBe(0);
  });

  it("caps scraps, slides them, and draws only live ones", () => {
    const scene = new Scene();
    const batch = new ScrapBatch(scene, 10, 1);
    batch.paper(100, 100, 25, ["cream"]);
    expect(batch.active).toBe(10);
    batch.shift(5);
    batch.step(0);
    const fake = fakeContext();
    named(scene, "scraps").graphics.onPostDraw?.(fake.ctx, 16);
    expect(fake.drawn()).toBe(10);
    for (let i = 0; i < 90; i += 1) {
      batch.step(FRAME);
    }
    expect(batch.active).toBe(0);
    batch.water(0, 0, 4, "foam");
    batch.clear();
    expect(batch.active).toBe(0);
  });

  it("caps gauges and clamps their fill", () => {
    const scene = new Scene();
    const meters = new MeterBatch(scene, 2, 1);
    meters.begin();
    meters.add(10, 10, 40, 2, "coral");
    meters.add(10, 10, 40, -1, "coral");
    meters.add(10, 10, 40, 0.5, "coral");
    expect(meters.active).toBe(2);
    const fake = fakeContext();
    named(scene, "meters").graphics.onPostDraw?.(fake.ctx, 16);
    expect(fake.drawn()).toBe(6);
  });

  it("reuses the oldest floating text and stacks new ones", () => {
    const texts = new FloatingTexts(new Scene(), 2, 1);
    texts.show("one", 0, 100);
    texts.show("two", 0, 100, true);
    expect(texts.labels[1]?.pos.y).toBeLessThan(100);
    texts.step(0.1);
    texts.show("three", 0, 100);
    expect(texts.active).toBe(2);
    expect(texts.labels.map((label) => label.text)).toContain("three");
    texts.step(5);
    expect(texts.active).toBe(0);
  });

  it("holds the clock still when fixed", () => {
    const clock = new ViewClock();
    clock.advance(0.5);
    clock.advance(-1);
    expect(clock.sec).toBe(0.5);
    expect(clock.ease(0, 10, 1)).toBe(0);
    clock.fix(2);
    clock.advance(1);
    expect(clock).toMatchObject({ sec: 2, dt: 0, isFixed: true });
    expect(clock.ease(0, 10, 1)).toBe(10);
    clock.fix(null);
    clock.wobble = false;
    clock.advance(1 / 6);
    expect([0, 1, 2, 3].map((index) => clock.pull(index))).toEqual([0, 0, 0, 0]);
  });

  it("times a fall back down to the water", () => {
    expect(secondsToFall(400, 60, 540)).toBeGreaterThan(secondsToFall(400, 30, 540));
    expect(secondsToFall(540, 0, 540)).toBe(0);
  });
});
