import { Actor, CollisionType, type Scene, vec } from "excalibur";
import { optimizeStaticActor } from "../../../shared/poolable.ts";
import { artInfo, useArt } from "../art/artRegistry.ts";
import { GROUND_PAD } from "../art/propArt.ts";
import {
  DIG_GOOD_SPOTS,
  DIG_SPOTS,
  DIG_TILES,
  DIG_WORLD_W,
  FRUIT_WARN_SEC,
  HOP_SAFE_SEC,
} from "../config.ts";
import type { DigState, GameState, Point, PropId } from "../contracts.ts";
import { CELL, VIEW_W } from "../contracts.ts";
import { digGroundY, nearestGoodSpot } from "../simulation/dig.ts";
import { nextAnimal, striding } from "./animalSprite.ts";
import { createSprite, pose, setVisible, SpritePool } from "./entityPools.ts";
import { GroundStrip } from "./groundStrip.ts";
import type { MeterBatch } from "./meterBatch.ts";
import type { ViewClock } from "./viewClock.ts";

const HELPER_SLOTS = 2;
const GOOSE_SLOTS = 3;
const FRUIT_SLOTS = 3;
const HEDGE_XS: readonly number[] = [330, 760, 1130, 1560, 1830];
const HEDGE_REACH = 86;
const HEDGE_ROOT = 12;
const HOP_PX = 46;
const CHEST_SCALE = 0.6;
const CHEST_STEP = 24;
/** Crown of a helper's head, above its feet. */
const HEAD_PX = 52;
const BANK_X = 46;
const MOVING_SEC = 0.12;

/** Actor y that stands a grounded prop on `groundY`. */
export function groundedY(id: PropId, groundY: number, scale = 1): number {
  const { height, anchorY } = artInfo(`prop/${id}`);
  return groundY - (height - GROUND_PAD - anchorY) * scale;
}

/** Mounds are as wide as a tile, so they sit in the middle of theirs and never straddle a step. */
export function moundX(spotX: number): number {
  return (Math.floor(spotX / CELL) + 0.5) * CELL;
}

export function digScroll(dig: DigState): number {
  const wanted = Math.min(DIG_WORLD_W - VIEW_W, Math.max(0, dig.captainX - VIEW_W / 2));
  return Math.round(wanted * 2) / 2;
}

/** The island. Its root slides left as the captain walks right; the camera stays put. */
export class DigView {
  private readonly root: Actor;
  private readonly ground: GroundStrip;
  private readonly hedges: SpritePool;
  private readonly spots: SpritePool;
  private readonly chests: SpritePool;
  private readonly geese: SpritePool;
  private readonly helpers: SpritePool;
  private readonly captain: SpritePool;
  private readonly vane: Actor;
  private readonly markers: SpritePool;
  private readonly fruit: SpritePool;
  private readonly helperXs: number[] = [];
  private readonly helperMoving: number[] = [];
  private seen: DigState | null = null;
  private vaneTurn = 1;
  private facing: 1 | -1 = 1;
  private digging = 0;
  private lastProgress = 0;
  private readonly focus: Point = { x: 0, y: 0 };

  constructor(scene: Scene) {
    this.root = new Actor({
      name: "tidewrack-island",
      pos: vec(0, 0),
      z: 0,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(this.root);
    scene.add(this.root);
    this.hedges = new SpritePool(this.root, "hedge", HEDGE_XS.length, 12);
    this.ground = new GroundStrip(this.root, "island-ground", 20, DIG_WORLD_W);
    this.spots = new SpritePool(this.root, "spot", DIG_SPOTS, 20.2);
    this.vane = createSprite(this.root, "vane", 20.8);
    this.geese = new SpritePool(this.root, "goose", GOOSE_SLOTS, 21);
    this.helpers = new SpritePool(this.root, "helper", HELPER_SLOTS, 21.3);
    this.chests = new SpritePool(this.root, "chest", DIG_GOOD_SPOTS, 21.6);
    this.captain = new SpritePool(this.root, "dig-captain", 1, 22);
    this.markers = new SpritePool(this.root, "fruit-marker", FRUIT_SLOTS, 23);
    this.fruit = new SpritePool(this.root, "falling-fruit", FRUIT_SLOTS, 24);
    setVisible(this.ground.actor, false);
  }

  get active(): number {
    return this.spots.active + this.geese.active + this.helpers.active + this.chests.active;
  }

  /** Dig-world position of the captain's feet. */
  get captainSpot(): Readonly<Point> {
    return this.focus;
  }

  sync(state: GameState, clock: ViewClock, scrollX: number, meters: MeterBatch): void {
    const { dig } = state;
    if (!dig) {
      if (this.seen) {
        this.leave();
      }
      return;
    }
    if (dig !== this.seen) {
      this.arrive(dig);
    }
    this.root.pos.x = -scrollX;
    this.ground.scrollX = scrollX;
    this.syncScenery();
    this.syncSpots(dig, scrollX, clock, meters);
    this.syncParty(state, dig, clock);
    this.syncGeese(dig, clock);
    this.syncFruit(dig, clock);
  }

  private arrive(dig: DigState): void {
    this.seen = dig;
    this.ground.tops.length = 0;
    for (let tile = 0; tile < DIG_TILES; tile += 1) {
      this.ground.tops.push(digGroundY(dig, (tile + 0.5) * CELL));
    }
    // One spare column past the edge of the world, so it does not end in a cliff on screen.
    this.ground.tops.push(this.ground.tops[DIG_TILES - 1] ?? 0);
    setVisible(this.ground.actor, true);
    this.facing = 1;
    this.vaneTurn = 1;
    this.digging = 0;
    this.lastProgress = totalProgress(dig);
    dig.helperX.forEach((x, i) => {
      this.helperXs[i] = x;
      this.helperMoving[i] = 0;
    });
  }

  private leave(): void {
    this.seen = null;
    setVisible(this.ground.actor, false);
    setVisible(this.vane, false);
    for (const pool of [
      this.hedges,
      this.spots,
      this.chests,
      this.geese,
      this.helpers,
      this.captain,
      this.markers,
      this.fruit,
    ]) {
      pool.hideAll();
    }
  }

  private syncScenery(): void {
    this.hedges.begin();
    for (const x of HEDGE_XS) {
      const hedge = this.hedges.next();
      if (hedge) {
        useArt(hedge, "prop/hedge");
        // Behind the ground and rooted at its lowest nearby step, so nothing hangs in the air.
        let low = 0;
        const last = Math.floor((x + HEDGE_REACH) / CELL);
        for (let tile = Math.floor((x - HEDGE_REACH) / CELL); tile <= last; tile += 1) {
          low = Math.max(low, this.ground.tops[tile] ?? 0);
        }
        pose(hedge, x, groundedY("hedge", low) + HEDGE_ROOT);
      }
    }
    this.hedges.end();
  }

  private syncSpots(dig: DigState, scrollX: number, clock: ViewClock, meters: MeterBatch): void {
    const progress = totalProgress(dig);
    this.digging = progress > this.lastProgress ? MOVING_SEC : Math.max(0, this.digging - clock.dt);
    this.lastProgress = progress;
    this.spots.begin();
    for (const spot of dig.spots) {
      const actor = this.spots.next();
      if (!actor) {
        break;
      }
      const id = spot.dug ? "digHole" : "digMound";
      const x = moundX(spot.x);
      const y = digGroundY(dig, x);
      useArt(actor, `prop/${id}`);
      const busy = !spot.dug && this.digging > 0 && Math.abs(spot.x - dig.captainX) < CELL;
      pose(actor, x + (busy ? Math.sin(clock.sec * 40) * 1.6 : 0), groundedY(id, y, 0.94), 0.94);
      if (!spot.dug && spot.progress > 0) {
        meters.add(x - scrollX, y - 152, 60, spot.progress, "mustard");
      }
    }
    this.spots.end();
  }

  private syncParty(state: GameState, dig: DigState, clock: ViewClock): void {
    this.helpers.begin();
    dig.helperX.forEach((x, i) => {
      const member = state.run.crew.find((item) => item.id === dig.helperIds[i]);
      if (!member) {
        return;
      }
      const gap = x - (this.helperXs[i] ?? x);
      this.helperXs[i] = x;
      this.helperMoving[i] =
        Math.abs(gap) > 0.05 ? MOVING_SEC : Math.max(0, (this.helperMoving[i] ?? 0) - clock.dt);
      const actor = nextAnimal(
        this.helpers,
        member.species,
        striding((this.helperMoving[i] ?? 0) > 0, false),
        this.digging > 0 && clock.beat(5, i),
        false,
        clock.pull(i + 1),
        clock.sec,
      );
      if (actor) {
        pose(actor, x, digGroundY(dig, x), 1, 0, x > dig.captainX);
      }
    });
    this.helpers.end();

    if (Math.abs(dig.captainVx) > 1) {
      this.facing = dig.captainVx > 0 ? 1 : -1;
    }
    const x = dig.captainX;
    const hopping = state.captain.hopSec > 0;
    const lift = hopping
      ? Math.sin(Math.PI * (1 - state.captain.hopSec / HOP_SAFE_SEC)) * HOP_PX
      : 0;
    this.focus.x = x;
    this.focus.y = digGroundY(dig, x);
    this.captain.begin();
    const captain = nextAnimal(
      this.captain,
      "captain",
      striding(Math.abs(dig.captainVx) > 1, hopping),
      this.digging > 0 && clock.beat(6),
      dig.dizzySec > 0,
      clock.pull(0),
      clock.sec,
    );
    if (captain) {
      pose(captain, x, this.focus.y - lift, 1.05, 0, this.facing < 0);
    }
    this.captain.end();
    this.syncVane(dig, clock, x, this.focus.y - lift);
    this.syncChests(dig, x);
  }

  /** Carried on the captain's back. It turns to face treasure, faster the closer it is. */
  private syncVane(dig: DigState, clock: ViewClock, x: number, y: number): void {
    const target = dig.spots[nearestGoodSpot(dig)];
    const gap = target ? target.x - x : 0;
    const near = target ? Math.max(0, 1 - Math.abs(gap) / 900) : 0;
    const wanted = gap >= 0 ? 1 : -1;
    if (clock.isFixed) {
      this.vaneTurn = wanted;
    } else {
      const turn = (2 + near * 12) * clock.dt;
      this.vaneTurn += Math.min(turn, Math.max(-turn, wanted - this.vaneTurn));
    }
    useArt(this.vane, "prop/weathervane");
    setVisible(this.vane, true);
    const lean = target ? Math.sin(clock.sec * (3 + near * 14)) * (0.03 + near * 0.05) : 0;
    this.vane.pos.setTo(x - this.facing * 20, groundedY("weathervane", y));
    this.vane.rotation = lean;
    // Seen edge-on halfway through a turn.
    this.vane.scale.setTo(Math.max(0.12, Math.abs(this.vaneTurn)), 1);
    this.vane.graphics.flipHorizontal = this.vaneTurn < 0;
  }

  /** The nearest helper balances the haul on its head; banked chests wait on the beach. */
  private syncChests(dig: DigState, captainX: number): void {
    this.chests.begin();
    const porter = dig.helperX[0];
    const haulX = porter ?? captainX - this.facing * 46;
    const lift = porter === undefined ? 0 : HEAD_PX;
    for (let i = 0; i < dig.carried + dig.banked; i += 1) {
      const chest = this.chests.next();
      if (!chest) {
        break;
      }
      useArt(chest, "prop/chest");
      const carried = i < dig.carried;
      const x = carried ? haulX : BANK_X + 40 * (i - dig.carried);
      const stack = carried ? lift + i * CHEST_STEP : 0;
      pose(chest, x, groundedY("chest", digGroundY(dig, x) - stack, CHEST_SCALE), CHEST_SCALE);
    }
    this.chests.end();
  }

  private syncGeese(dig: DigState, clock: ViewClock): void {
    this.geese.begin();
    dig.geese.forEach((goose, i) => {
      const actor = this.geese.next();
      if (!actor) {
        return;
      }
      const id = goose.hasChest ? "gooseWithChest" : "goose";
      useArt(actor, `prop/${id}`);
      const stunned = goose.stunSec > 0;
      const waddle = stunned
        ? Math.sin(clock.sec * 20) * 0.05 - 0.3
        : Math.sin(clock.sec * 9 + i) * 0.06;
      const y = groundedY(id, digGroundY(dig, goose.x), 0.9);
      pose(actor, goose.x, y, 0.9, waddle * goose.facing, goose.facing < 0);
    });
    this.geese.end();
  }

  private syncFruit(dig: DigState, clock: ViewClock): void {
    this.markers.begin();
    this.fruit.begin();
    for (const item of dig.fruit) {
      if (!item.active) {
        continue;
      }
      const marker = this.markers.next();
      const fruit = this.fruit.next();
      if (!marker || !fruit) {
        break;
      }
      const wait = item.warnSec / FRUIT_WARN_SEC;
      useArt(marker, "prop/landingMarker");
      pose(marker, item.x, digGroundY(dig, item.x) - 6, 0.8 + 0.5 * wait, wait * 1.2);
      useArt(fruit, "prop/bigFruit");
      const shiver = item.warnSec > 0 ? Math.sin(clock.sec * 38) * 2.5 : 0;
      pose(fruit, item.x + shiver, item.y - 18);
    }
    this.markers.end();
    this.fruit.end();
  }
}

function totalProgress(dig: DigState): number {
  let total = 0;
  for (const spot of dig.spots) {
    total += spot.progress;
  }
  return total;
}
