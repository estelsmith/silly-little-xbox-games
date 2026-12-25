import { type Actor, BoundingBox, type ExcaliburGraphicsContext, type Scene } from "excalibur";
import { VecPool } from "../../../shared/vecPool.ts";
import { type AnyArtId, prebakeArt, releaseArt, useArt } from "../art/artRegistry.ts";
import { type SceneryId, seaInk } from "../art/stripArt.ts";
import { DIG_BELL_SEC, DIG_SEC, FLOTSAM_SPEED, REGIONS } from "../config.ts";
import type { GameState, StripId } from "../contracts.ts";
import {
  createDrawnActor,
  createSprite,
  FlatSheet,
  paint,
  pose,
  setVisible,
  setZ,
  type SpriteHost,
} from "./entityPools.ts";
import type { ViewClock } from "./viewClock.ts";

const STRIP_W = 1344;
/** Strips start this far off screen, so a shaken camera never finds their edge. */
const BLEED = 8;
const IDLE_DRIFT = 9;
const FRONT_Z = 20;

interface Layer {
  readonly strip: Exclude<StripId, "landmark">;
  readonly z: number;
  readonly y: number;
  /** Share of the front wave's speed. */
  readonly depth: number;
}

const LAYERS: readonly Layer[] = [
  { strip: "sky", z: 0, y: -BLEED, depth: 0.03 },
  { strip: "hills", z: 2, y: 362, depth: 0.1 },
  { strip: "orchard", z: 3, y: 322, depth: 0.28 },
  { strip: "waveBack", z: 8, y: 496, depth: 0.7 },
  { strip: "waveFront", z: FRONT_Z, y: 536, depth: 1 },
];
const STRIPS: readonly StripId[] = ["sky", "hills", "orchard", "landmark", "waveBack", "waveFront"];

const LANDMARK_Y = 108;
const LANDMARK_SCALE = 0.95;
const LANDMARK_FIGHT_X = 470;
const LANDMARK_START_X = 1060;
const FRONT_H = 90;
/** The tide creeps up the beach, then hurries once the bell has gone. */
const TIDE_LOW = 100;
const TIDE_BELL = 72;
const TIDE_HIGH = 34;
/** The sea behind an island sits a little lower... */
const DIG_SEA_DROP = 24;
/** ...and the far shore comes down further, or sky would show between its foot and the waves. */
const DIG_SHORE_DROP = 30;
/** That sea is drawn deeper too, to reach down behind the lowest beach. */
const DIG_SEA_DEPTH = 1.25;

/** In a brawl the near wave rises to cover what hangs under the rival's magnified deck. */
export const BRAWL_SWELL = 20;

const BEAM_Y = 217;
const BEAM_X = 717;
const BEAM_AIM_Y = 520;
const BEAM_SPLIT = 0.13;

const GUST_LINES = 18;
const GUST_SPAN = 1560;
const GUST_SPEED = 1050;

/** Which set of strips a moment belongs to. */
export function sceneryFor(state: GameState): SceneryId {
  if (state.harbour) {
    return REGIONS[state.harbour.region]?.id ?? "pippin";
  }
  if (state.phase === "title") {
    return "pippin";
  }
  const region = Math.floor(state.run.columnIndex / 3);
  return REGIONS[region]?.id ?? "finale";
}

/** Raises the tide over the beach as a dig runs out of time. */
export function tideDrop(remainingSec: number): number {
  if (remainingSec > DIG_BELL_SEC) {
    const share = (remainingSec - DIG_BELL_SEC) / (DIG_SEC - DIG_BELL_SEC);
    return TIDE_BELL + (TIDE_LOW - TIDE_BELL) * share;
  }
  return TIDE_HIGH + (TIDE_BELL - TIDE_HIGH) * (remainingSec / DIG_BELL_SEC);
}

/** Wind you can see: cream strokes racing past during a gust. */
class GustLines {
  readonly actor: Actor;
  private readonly ends = new VecPool(GUST_LINES * 2);
  private strength = 0;
  private dir = 1;
  private sec = 0;

  constructor(host: SpriteHost, z: number) {
    this.actor = createDrawnActor(host, "gust", z, new BoundingBox(0, 0, 1280, 720), (ctx) => {
      this.draw(ctx);
    });
    setVisible(this.actor, false);
  }

  sync(strength: number, dir: 1 | -1, sec: number): void {
    this.strength = strength;
    this.dir = dir;
    this.sec = sec;
    setVisible(this.actor, strength > 0);
  }

  private draw(ctx: ExcaliburGraphicsContext): void {
    this.ends.reset();
    ctx.save();
    ctx.opacity *= 0.35 + 0.45 * this.strength;
    const shown = Math.ceil(GUST_LINES * this.strength);
    for (let i = 0; i < shown; i += 1) {
      const travel = this.sec * GUST_SPEED * (0.8 + (i % 5) * 0.09) + i * 331;
      const along = travel % GUST_SPAN;
      const x = this.dir > 0 ? along - 140 : 1420 - along;
      const y = 60 + ((i * 97) % 430);
      const length = (70 + ((i * 53) % 90)) * this.dir;
      ctx.drawLine(this.ends.next(x, y), this.ends.next(x + length, y), paint("cream"), 3);
    }
    ctx.restore();
  }
}

/** Sky, distance, sea and weather: everything behind the rafts, and the wave in front of them. */
export class SeaView {
  scenery: SceneryId | null = null;
  private readonly strips: readonly (readonly [Actor, Actor])[];
  private readonly landmark: Actor;
  private readonly sun: Actor;
  private readonly beams: readonly [Actor, Actor];
  private readonly buoy: Actor;
  private readonly gust: GustLines;
  private readonly dim: FlatSheet;
  private readonly deep: FlatSheet;
  private travel = 0;

  constructor(private readonly host: Scene) {
    this.strips = LAYERS.map(({ strip, z }) => [
      createSprite(host, `${strip}-a`, z),
      createSprite(host, `${strip}-b`, z),
    ]);
    this.sun = createSprite(host, "sun", 1);
    this.landmark = createSprite(host, "landmark", 4);
    this.beams = [createSprite(host, "beam-a", 5), createSprite(host, "beam-b", 5)];
    this.dim = new FlatSheet(host, "dim", 9, 1300, 740, "ink");
    this.dim.actor.pos.setTo(-10, -10);
    this.dim.actor.graphics.opacity = 0;
    this.buoy = createSprite(host, "buoy", 19.5);
    this.deep = new FlatSheet(host, "deep", FRONT_Z, 1300, 260, "teal");
    this.gust = new GustLines(host, 21);
  }

  /** `scrollX` is how far a dig has scrolled. */
  sync(state: GameState, clock: ViewClock, scrollX: number): void {
    const scenery = sceneryFor(state);
    if (scenery !== this.scenery) {
      this.show(scenery);
    }
    const speed = state.phase === "sailing" ? FLOTSAM_SPEED : IDLE_DRIFT;
    this.travel += speed * clock.dt;
    this.placeStrips(state, clock, scrollX);
    this.placeLandmark(state, scrollX);
    this.syncWeather(state, clock);
  }

  private show(scenery: SceneryId): void {
    const old = this.scenery;
    prebakeArt(STRIPS.map((strip): AnyArtId => `strip/${scenery}/${strip}`));
    LAYERS.forEach(({ strip }, i) => {
      for (const actor of this.strips[i] ?? []) {
        useArt(actor, `strip/${scenery}/${strip}`);
        setVisible(actor, true);
      }
    });
    useArt(this.landmark, `strip/${scenery}/landmark`);
    // The chain posts of the last scene stand in front of the Great Stopper.
    setZ(this.landmark, scenery === "finale" ? 2.5 : 4);
    this.deep.ink = seaInk(scenery);
    setVisible(this.sun, scenery !== "finale");
    if (scenery === "lights") {
      useArt(this.sun, "prop/moon");
      pose(this.sun, 330, 128, 0.8);
    } else {
      useArt(this.sun, "prop/sun");
      pose(this.sun, 1168, scenery === "steps" ? 176 : 206);
    }
    if (old) {
      releaseArt(`strip/${old}/`, this.host.engine);
    }
    this.scenery = scenery;
  }

  private placeStrips(state: GameState, clock: ViewClock, scrollX: number): void {
    const travelled = clock.isFixed ? clock.sec * IDLE_DRIFT : this.travel;
    const drop = state.dig ? tideDrop(state.dig.remainingSec) : 0;
    LAYERS.forEach(({ strip, y, depth, z }, i) => {
      const pair = this.strips[i];
      if (!pair) {
        return;
      }
      // Half pixels: smooth to the eye, and the two copies always meet exactly.
      const along = Math.round(((travelled + scrollX) * depth * 2) % (STRIP_W * 2)) / 2;
      let top = y;
      if (strip === "waveFront") {
        top += drop - (state.brawl ? BRAWL_SWELL : 0) + Math.sin(clock.sec * 1.1) * 2;
        setZ(pair[0], state.dig ? 25 : z);
        setZ(pair[1], state.dig ? 25 : z);
        this.deep.actor.pos.setTo(-10, top + FRONT_H - 1);
        setZ(this.deep.actor, state.dig ? 25 : z);
      } else if (strip === "waveBack") {
        const depthScale = state.dig ? DIG_SEA_DEPTH : 1;
        if (pair[0].scale.y !== depthScale) {
          pair[0].scale.setTo(1, depthScale);
          pair[1].scale.setTo(1, depthScale);
        }
        top += (state.dig ? DIG_SEA_DROP : 0) + Math.sin(clock.sec * 0.8 + 1) * 1.5;
      } else if (strip !== "sky" && state.dig) {
        top += DIG_SHORE_DROP;
      }
      pair[0].pos.setTo(-along - BLEED, top);
      pair[1].pos.setTo(STRIP_W - along - BLEED, top);
    });
  }

  /** It comes into view during a leg and is where it should be on arrival. */
  private placeLandmark(state: GameState, scrollX: number): void {
    let x = LANDMARK_FIGHT_X;
    let y = LANDMARK_Y;
    if (state.sailing) {
      const left = state.sailing.remainingSec / state.sailing.totalSec;
      x += (LANDMARK_START_X - LANDMARK_FIGHT_X) * left;
    } else if (state.dig) {
      x += 160 - scrollX * 0.2;
      y += DIG_SHORE_DROP;
    } else if (state.phase !== "fight" && state.phase !== "finale") {
      x = 800;
    }
    setVisible(this.landmark, state.result?.outcome !== "won");
    pose(this.landmark, x, y, LANDMARK_SCALE);
  }

  private syncWeather(state: GameState, clock: ViewClock): void {
    const { duel } = state;
    const fighting = state.phase === "fight" && duel !== null;
    const shining = fighting && duel.beamX >= 0;
    this.beams.forEach((beam, i) => {
      setVisible(beam, shining);
      if (shining) {
        useArt(beam, "set/beam");
        const angle = Math.atan2(BEAM_AIM_Y - BEAM_Y, duel.beamX - BEAM_X);
        pose(beam, BEAM_X, BEAM_Y, 1.25, angle + (i === 0 ? -BEAM_SPLIT : BEAM_SPLIT));
      }
    });

    const dark = fighting && duel.dimSec > 0 ? 0.5 : 0;
    const { graphics } = this.dim.actor;
    if (graphics.opacity !== dark) {
      graphics.opacity =
        Math.abs(graphics.opacity - dark) < 0.01 ? dark : clock.ease(graphics.opacity, dark, 7);
    }
    setVisible(this.dim.actor, graphics.opacity > 0);

    const windy = fighting && this.scenery === "steps";
    setVisible(this.buoy, windy);
    if (windy) {
      useArt(this.buoy, "prop/bellBuoy");
      const ringing = duel.gustWarnSec > 0;
      const lean = duel.gustSec > 0 ? 0.22 * duel.gustDir : 0;
      const swing = ringing ? Math.sin(clock.sec * 15) * 0.32 : Math.sin(clock.sec * 1.4) * 0.06;
      pose(this.buoy, 604, 500 + Math.sin(clock.sec * 1.2) * 3, 1, lean + swing);
      this.gust.sync(duel.gustSec > 0 ? 1 : ringing ? 0.3 : 0, duel.gustDir, clock.sec);
    } else {
      this.gust.sync(0, 1, 0);
    }
  }
}
