import type { Actor, Scene } from "excalibur";
import { useArt } from "../art/artRegistry.ts";
import {
  BRAWL_DECK_Y,
  BRAWL_LEFT,
  BRAWL_RIGHT,
  HEAVY_CHARGE_SEC,
  RIVAL_BLOW_SEC,
  SWING_SEC,
} from "../config.ts";
import type { BrawlState, Fighter, GameState, RivalId } from "../contracts.ts";
import { CELL } from "../contracts.ts";
import { nextAnimal, nextRival, poseLadle, striding } from "./animalSprite.ts";
import { createSprite, pose, setVisible, setZ, SpritePool } from "./entityPools.ts";
import type { MeterBatch } from "./meterBatch.ts";
import { RAFT_MID, type RaftView } from "./raftView.ts";
import type { ViewClock } from "./viewClock.ts";

/** The captain, three friends and up to five rivals. */
const FIGHTER_SLOTS = 9;
const HULL_W = 330;
const HULL_SCALE = (BRAWL_RIGHT - BRAWL_LEFT) / HULL_W;
const HULL_DECK = 67;
const HURT_SEC = 0.22;
const FALL_SEC = 0.9;
const FIGHTER_SCALE = 1.1;
const PLANK_W = 256;
const FRIEND_Z = 18;
/** The player must never lose sight of the captain in a crowd. */
const CAPTAIN_Z = 18.4;
/** Everybody walks up to the same foe, so a queue forms instead of a heap. */
const QUEUE_STEP = 19;
const QUEUE_EASE = 9;

interface FighterTrace {
  x: number;
  hp: number;
  maxHp: number;
  hurtSec: number;
  outSec: number;
  movingSec: number;
  /** How far back in the queue this one is drawn. */
  queue: number;
}

/** A scuffle on the rival's own deck, their raft filling the stage. */
export class BrawlView {
  private readonly hull: Actor;
  private readonly plank: Actor;
  private readonly theirs: SpritePool;
  private readonly ours: SpritePool;
  private readonly ladle: Actor;
  private readonly traces: FighterTrace[] = Array.from({ length: FIGHTER_SLOTS }, () => ({
    x: 0,
    hp: 0,
    maxHp: 1,
    hurtSec: 0,
    outSec: 0,
    movingSec: 0,
    queue: 0,
  }));
  private seen: BrawlState | null = null;

  constructor(
    scene: Scene,
    private readonly raft: RaftView,
  ) {
    this.hull = createSprite(scene, "brawl-hull", 10);
    this.plank = createSprite(scene, "brawl-plank", 16.8);
    this.theirs = new SpritePool(scene, "foe", 5, 17);
    this.ours = new SpritePool(scene, "friend", 4, FRIEND_Z);
    this.ladle = createSprite(scene, "brawl-ladle", 18.5);
  }

  get active(): number {
    return this.theirs.active + this.ours.active;
  }

  sync(state: GameState, clock: ViewClock, meters: MeterBatch): void {
    const { brawl } = state;
    setVisible(this.hull, brawl !== null);
    setVisible(this.plank, brawl !== null);
    this.theirs.begin();
    this.ours.begin();
    let ladle = false;
    if (brawl) {
      if (brawl !== this.seen) {
        this.meet(brawl);
      }
      this.stage(state, state.duel?.rival ?? "stoats");
      brawl.fighters.forEach((fighter, index) => {
        const trace = this.traces[index];
        if (trace && this.placeFighter(brawl, trace, index, clock, meters)) {
          ladle = this.placeLadle(brawl, fighter, clock) || ladle;
        }
      });
    }
    this.seen = brawl;
    setVisible(this.ladle, ladle);
    this.theirs.end();
    this.ours.end();
  }

  private meet(brawl: BrawlState): void {
    brawl.fighters.forEach((fighter, index) => {
      const trace = this.traces[index];
      if (trace) {
        const { x, hp } = fighter;
        Object.assign(trace, {
          x,
          hp,
          maxHp: Math.max(1, hp),
          hurtSec: 0,
          outSec: 0,
          movingSec: 0,
          queue: 0,
        });
      }
    });
  }

  private stage(state: GameState, rival: RivalId): void {
    useArt(this.hull, rival === "wrens" ? "hull/stoats" : `hull/${rival}`);
    const middle = (BRAWL_LEFT + BRAWL_RIGHT) / 2;
    pose(this.hull, middle, BRAWL_DECK_Y + HULL_DECK * HULL_SCALE, HULL_SCALE);
    // From the right-hand end of our raft to their rail.
    let right = 0;
    for (const part of state.run.raft.parts) {
      right = Math.max(right, part.row === 1 ? (part.col + 1) * CELL : 0);
    }
    const from = this.raft.frame.x + (right - RAFT_MID) * this.raft.frame.scale - 14;
    const to = BRAWL_LEFT + 26;
    useArt(this.plank, "prop/gangplank");
    pose(this.plank, (from + to) / 2, BRAWL_DECK_Y + 8, Math.max(0.35, (to - from) / PLANK_W));
  }

  private placeFighter(
    brawl: BrawlState,
    trace: FighterTrace,
    index: number,
    clock: ViewClock,
    meters: MeterBatch,
  ): boolean {
    const fighter = brawl.fighters[index];
    if (!fighter) {
      return false;
    }
    this.follow(fighter, trace, clock);
    trace.queue = clock.ease(trace.queue, queueing(brawl, index) * QUEUE_STEP, QUEUE_EASE);
    if (trace.outSec >= FALL_SEC) {
      return false;
    }
    const moving = trace.movingSec > 0;
    const hurt = trace.hurtSec > 0 || fighter.stunSec > 0 || fighter.out;
    const actor =
      fighter.side === "theirs"
        ? nextRival(this.theirs, fighter.rival ?? "stoats", moving, hurt, clock.sec + index * 0.06)
        : nextAnimal(
            this.ours,
            fighter.isCaptain ? "captain" : (fighter.species ?? "otter"),
            striding(moving, fighter.lift > 0),
            isStriking(fighter),
            hurt,
            clock.pull(index),
            clock.sec,
          );
    if (!actor) {
      return false;
    }
    let y = BRAWL_DECK_Y - fighter.lift;
    let turn = 0;
    let x = fighter.x + (fighter.side === "ours" ? -trace.queue : trace.queue);
    if (fighter.out) {
      // Up, over and gone.
      const t = trace.outSec;
      const away = fighter.x > (BRAWL_LEFT + BRAWL_RIGHT) / 2 ? 1 : -1;
      x += away * t * 130;
      y += -260 * t + 620 * t * t;
      turn = away * t * 5;
    } else if (fighter.side === "theirs" && fighter.attackSec > RIVAL_BLOW_SEC - 0.15) {
      x += 12 * fighter.facing;
    } else if (isStriking(fighter)) {
      turn = 0.1 * fighter.facing;
    }
    if (fighter.side === "ours") {
      setZ(actor, fighter.isCaptain ? CAPTAIN_Z : FRIEND_Z);
    }
    pose(actor, x, y, FIGHTER_SCALE, turn, fighter.facing < 0);
    if (!fighter.out && fighter.hp < trace.maxHp) {
      const ink = fighter.side === "ours" ? "teal" : "coral";
      meters.add(x, y - 84, 44, fighter.hp / trace.maxHp, ink);
    }
    return fighter.isCaptain && !fighter.out;
  }

  private follow(fighter: Fighter, trace: FighterTrace, clock: ViewClock): void {
    const strode = Math.abs(fighter.x - trace.x) > 0.3;
    trace.movingSec = strode ? 0.1 : Math.max(0, trace.movingSec - clock.dt);
    trace.x = fighter.x;
    trace.hurtSec = fighter.hp < trace.hp ? HURT_SEC : Math.max(0, trace.hurtSec - clock.dt);
    trace.hp = fighter.hp;
    trace.outSec = fighter.out ? trace.outSec + clock.dt : 0;
  }

  /** Raised further the longer it is wound up, and quivering once it is ready. */
  private placeLadle(brawl: BrawlState, captain: Fighter, clock: ViewClock): boolean {
    const swinging = captain.attackSec > 0;
    const wound = Math.min(1, brawl.chargeSec / HEAVY_CHARGE_SEC);
    if (!swinging && wound <= 0) {
      return false;
    }
    const swing = swinging
      ? 1 - captain.attackSec / SWING_SEC
      : -0.4 * wound + (wound >= 1 ? Math.sin(clock.sec * 50) * 0.06 : 0);
    useArt(this.ladle, "prop/ladle");
    poseLadle(
      this.ladle,
      captain.x + 16 * captain.facing,
      BRAWL_DECK_Y - captain.lift - 32,
      captain.facing,
      swing,
      1.15 + 0.25 * wound,
    );
    return true;
  }
}

/** How many on the same side already stand where this one does. The captain never queues. */
function queueing(brawl: BrawlState, index: number): number {
  const fighter = brawl.fighters[index];
  let ahead = 0;
  if (fighter && !fighter.isCaptain && !fighter.out) {
    for (const other of brawl.fighters.slice(0, index)) {
      const near = Math.abs(other.x - fighter.x) < QUEUE_STEP;
      ahead += other.side === fighter.side && !other.out && !other.isCaptain && near ? 1 : 0;
    }
  }
  return ahead;
}

/** Arm up just as the blow falls. */
function isStriking(fighter: Fighter): boolean {
  return fighter.isCaptain ? fighter.attackSec > 0 : fighter.attackSec < 0.16;
}
