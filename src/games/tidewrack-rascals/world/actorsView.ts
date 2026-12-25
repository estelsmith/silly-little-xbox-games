import type { Actor, Scene } from "excalibur";
import { useArt } from "../art/artRegistry.ts";
import {
  BOARDER_SLOTS,
  CREW_GRIT,
  MAX_CREW,
  PARTS,
  RIVAL_BLOW_SEC,
  RIVAL_HP,
  SWING_SEC,
} from "../config.ts";
import type {
  CrewMember,
  GameState,
  JobId,
  Point,
  SimEvent,
  SpeciesId,
  Walker,
} from "../contracts.ts";
import { RAFT_BASE_Y } from "../contracts.ts";
import { isAtWork } from "../simulation/crew.ts";
import { walkerLocal } from "../simulation/nav.ts";
import { findPart } from "../simulation/raft.ts";
import { nextAnimal, nextRival, poseLadle } from "./animalSprite.ts";
import { createSprite, pose, setVisible, setZ, SpritePool } from "./entityPools.ts";
import type { MeterBatch } from "./meterBatch.ts";
import { RAFT_MID, type RaftView } from "./raftView.ts";
import type { ViewClock } from "./viewClock.ts";

const BUBBLE_SLOTS = 8;
const BUBBLE_SEC = 2.4;
const CREW_Z = 18;
const CAPTAIN_Z = 19;
/** Between our floats and the front wave. */
const SWIM_Z = 19.4;
/** World y of a swimmer's feet: deep enough that only head and shoulders show. */
const SWIM_Y = RAFT_BASE_Y + 12;
/** Sideways steps for animals sharing a cell. The first one keeps the middle. */
const HUDDLE: readonly number[] = [0, -21, 21, -11, 11, 30];
/** Operators stand beside their machine, so it can still be seen. */
const BESIDE = -24;
const HURT_SEC = 0.22;
const EASE = 9;
const STACK_OFFSET = 40;

interface Bubble {
  crewId: number;
  job: JobId;
  leftSec: number;
}

/** Remembers small per-slot things the simulation does not: easing and hurt flashes. */
interface Trace {
  key: number;
  offset: number;
  hp: number;
  hurtSec: number;
}

function createTraces(count: number): Trace[] {
  return Array.from({ length: count }, () => ({ key: -1, offset: 0, hp: 0, hurtSec: 0 }));
}

/** Everybody aboard: crew, captain, boarders, and what the crew is thinking. */
export class ActorsView {
  private readonly crew: SpritePool;
  private readonly captain: SpritePool;
  private readonly boarders: SpritePool;
  private readonly bubbles: SpritePool;
  private readonly icons: SpritePool;
  private readonly ladle: Actor;
  private readonly crewTraces = createTraces(MAX_CREW);
  private readonly boarderTraces = createTraces(BOARDER_SLOTS);
  private readonly thoughts: Bubble[] = [];
  /** Cells taken so far this frame, to spread out anybody who shares one. */
  private readonly cells: number[] = [];
  private readonly spot: Point = { x: 0, y: 0 };

  constructor(
    private readonly raft: RaftView,
    scene: Scene,
  ) {
    this.boarders = new SpritePool(raft.root, "boarder", BOARDER_SLOTS, 17);
    this.crew = new SpritePool(raft.root, "crew", MAX_CREW, CREW_Z);
    this.captain = new SpritePool(raft.root, "captain", 1, CAPTAIN_Z);
    this.ladle = createSprite(raft.root, "ladle", CAPTAIN_Z + 0.1);
    this.bubbles = new SpritePool(scene, "bubble", BUBBLE_SLOTS, 22);
    this.icons = new SpritePool(scene, "bubble-icon", BUBBLE_SLOTS, 22.1);
  }

  get counts(): { crew: number; captain: number; boarders: number; bubbles: number } {
    return {
      crew: this.crew.active,
      captain: this.captain.active,
      boarders: this.boarders.active,
      bubbles: this.bubbles.active,
    };
  }

  handleEvent(event: SimEvent): void {
    if (event.type === "jobChanged" && event.job !== "idle") {
      this.think(event.crewId, event.job);
    } else if (event.type === "wentSoggy") {
      this.forget(event.crewId);
    }
  }

  clearBubbles(): void {
    this.thoughts.length = 0;
  }

  sync(state: GameState, clock: ViewClock, meters: MeterBatch): void {
    this.cells.length = 0;
    const ashore = state.phase === "dig" || state.phase === "brawl";
    const away = state.result?.outcome === "won";
    this.syncCaptain(state, clock, !ashore && !state.result);
    this.syncCrew(state, clock, meters, away);
    this.syncBoarders(state, clock, meters);
    this.syncBubbles(state, clock);
  }

  private syncCaptain(state: GameState, clock: ViewClock, aboard: boolean): void {
    const { captain } = state;
    const swinging = aboard && captain.work === "swing" && captain.swingSec > 0;
    this.captain.begin();
    if (aboard && captain.soggySec > 0) {
      this.swim(this.captain, "captain", captain.walker, 0, clock);
    } else if (aboard) {
      const { walker, work } = captain;
      const atGun = work === "station";
      const working =
        atGun || work === "patch" || work === "bail" || swinging ? clock.beat(4) || atGun : false;
      const actor = nextAnimal(
        this.captain,
        "captain",
        walker,
        working,
        false,
        clock.pull(0),
        clock.sec,
      );
      if (actor) {
        setZ(actor, CAPTAIN_Z);
        walkerLocal(walker, this.spot);
        const beside = atGun && walker.popSec <= 0 ? BESIDE : 0;
        const x = this.spot.x - RAFT_MID + beside;
        pose(actor, x, this.spot.y, 1, 0, !atGun && walker.facing < 0);
        this.cells.push(walker.nextCell < 0 ? walker.cell : -1);
        if (swinging) {
          useArt(this.ladle, "prop/ladle");
          const swing = 1 - captain.swingSec / SWING_SEC;
          poseLadle(this.ladle, x + 14 * walker.facing, this.spot.y - 28, walker.facing, swing, 1);
        }
      }
    }
    setVisible(this.ladle, swinging);
    this.captain.end();
  }

  private syncCrew(state: GameState, clock: ViewClock, meters: MeterBatch, away: boolean): void {
    this.crew.begin();
    if (away) {
      this.crew.end();
      return;
    }
    const lost = state.result?.outcome === "lost";
    state.run.crew.forEach((member, index) => {
      if (isElsewhere(state, member)) {
        return;
      }
      if (member.soggySec > 0 || lost) {
        this.swim(this.crew, member.species, member.walker, index + 1, clock);
        return;
      }
      this.placeMember(state, member, index, clock);
      if (member.grit < CREW_GRIT) {
        this.gauge(meters, member.grit / CREW_GRIT);
      }
    });
    this.crew.end();
  }

  private placeMember(state: GameState, member: CrewMember, index: number, clock: ViewClock): void {
    const { walker, assignment } = member;
    const atWork = assignment.job !== "idle" && isAtWork(member);
    const actor = nextAnimal(
      this.crew,
      member.species,
      walker,
      atWork && clock.beat(4, index),
      member.dizzySec > 0,
      clock.pull(index),
      clock.sec,
    );
    const trace = this.crewTraces[index];
    if (!actor || !trace) {
      return;
    }
    setZ(actor, CREW_Z);
    const part = atWork ? findPart(state.run.raft, assignment.partId) : null;
    const machine = part !== null && PARTS[part.kind].partClass === "fixture";
    const operating = machine && assignment.job !== "patch";
    this.place(actor, walker, trace, member.id, operating ? BESIDE : null, clock);
    if (operating && actor.graphics.flipHorizontal) {
      actor.graphics.flipHorizontal = false;
    }
  }

  /** Stands an animal in its cell, eased aside when the cell is shared or holds a machine. */
  private place(
    actor: Actor,
    walker: Walker,
    trace: Trace,
    key: number,
    beside: number | null,
    clock: ViewClock,
  ): void {
    const settled = walker.nextCell < 0 && walker.popSec <= 0;
    let target = 0;
    if (settled) {
      let sharing = 0;
      for (const cell of this.cells) {
        sharing += cell === walker.cell ? 1 : 0;
      }
      target = beside ?? HUDDLE[Math.min(sharing, HUDDLE.length - 1)] ?? 0;
    }
    this.cells.push(settled ? walker.cell : -1);
    trace.offset = trace.key === key ? clock.ease(trace.offset, target, EASE) : target;
    trace.key = key;
    walkerLocal(walker, this.spot);
    this.spot.x += trace.offset;
    pose(actor, this.spot.x - RAFT_MID, this.spot.y, 1, 0, walker.facing < 0);
  }

  private syncBoarders(state: GameState, clock: ViewClock, meters: MeterBatch): void {
    this.boarders.begin();
    this.cells.length = 0;
    const { duel } = state;
    if (duel && state.phase !== "brawl") {
      duel.boarders.forEach((boarder, index) => {
        const trace = this.boarderTraces[index];
        if (!boarder.active || !trace) {
          return;
        }
        if (trace.key !== boarder.id) {
          trace.hurtSec = 0;
        } else if (boarder.hp < trace.hp) {
          trace.hurtSec = HURT_SEC;
        } else {
          trace.hurtSec = Math.max(0, trace.hurtSec - clock.dt);
        }
        trace.hp = boarder.hp;
        const { walker } = boarder;
        const hurt = trace.hurtSec > 0 || boarder.dizzySec > 0;
        const actor = nextRival(
          this.boarders,
          boarder.rival,
          walker.nextCell >= 0,
          hurt,
          clock.sec + index * 0.07,
        );
        if (!actor) {
          return;
        }
        this.place(actor, walker, trace, boarder.id, null, clock);
        if (boarder.attackSec > RIVAL_BLOW_SEC - 0.16) {
          actor.pos.x += 10 * walker.facing;
        }
        const full = RIVAL_HP[boarder.rival];
        if (boarder.hp < full) {
          this.gauge(meters, boarder.hp / full);
        }
      });
    }
    this.boarders.end();
  }

  /** Gauge over whoever was placed last. */
  private gauge(meters: MeterBatch, ratio: number): void {
    this.raft.toWorld(this.spot.x, this.spot.y - 72, this.spot);
    meters.add(this.spot.x, this.spot.y, 38, ratio, "coral");
  }

  private swim(
    pool: SpritePool,
    who: SpeciesId | "captain",
    walker: Walker,
    index: number,
    clock: ViewClock,
  ): void {
    const actor = nextAnimal(pool, who, walker, false, true, clock.pull(index), clock.sec);
    if (!actor) {
      return;
    }
    const { frame } = this.raft;
    walkerLocal(walker, this.spot);
    // World depth, whatever the raft's scale, and nobody treads on anybody else.
    const y = (SWIM_Y + Math.sin(clock.sec * 3 + index) * 3 - frame.y) / frame.scale;
    const drift = (index % 2 === 0 ? 1 : -1) * Math.ceil(index / 2) * STACK_OFFSET;
    setZ(actor, SWIM_Z);
    pose(actor, this.spot.x - RAFT_MID + drift, y, 1, Math.sin(clock.sec * 2 + index) * 0.1);
  }

  private think(crewId: number, job: JobId): void {
    let thought = this.thoughts.find((item) => item.crewId === crewId);
    if (!thought) {
      thought =
        this.thoughts.length < BUBBLE_SLOTS
          ? { crewId, job, leftSec: 0 }
          : this.thoughts.find((item) => item.leftSec <= 0);
      if (!thought) {
        return;
      }
      if (!this.thoughts.includes(thought)) {
        this.thoughts.push(thought);
      }
    }
    thought.crewId = crewId;
    thought.job = job;
    thought.leftSec = BUBBLE_SEC;
  }

  private forget(crewId: number): void {
    for (const thought of this.thoughts) {
      if (thought.crewId === crewId) {
        thought.leftSec = 0;
      }
    }
  }

  private syncBubbles(state: GameState, clock: ViewClock): void {
    this.bubbles.begin();
    this.icons.begin();
    for (const thought of this.thoughts) {
      if (thought.leftSec <= 0) {
        continue;
      }
      thought.leftSec -= clock.dt;
      const index = state.run.crew.findIndex((member) => member.id === thought.crewId);
      const member = state.run.crew[index];
      if (!member || member.soggySec > 0 || isElsewhere(state, member) || state.result) {
        continue;
      }
      const bubble = this.bubbles.next();
      const icon = this.icons.next();
      if (!bubble || !icon) {
        break;
      }
      const age = BUBBLE_SEC - thought.leftSec;
      const grow = clock.isFixed ? 1 : Math.min(1, age * 7, thought.leftSec * 9);
      walkerLocal(member.walker, this.spot);
      const offset = this.crewTraces[index]?.offset ?? 0;
      this.raft.toWorld(this.spot.x + offset, this.spot.y - 62, this.spot);
      useArt(bubble, "set/bubble");
      useArt(icon, `icon/${thought.job}`);
      pose(bubble, this.spot.x, this.spot.y, grow);
      pose(icon, this.spot.x, this.spot.y - 35 * grow, 0.68 * grow);
    }
    this.bubbles.end();
    this.icons.end();
  }
}

/** Helpers on a dig and fighters in a brawl are drawn there instead. */
function isElsewhere(state: GameState, member: CrewMember): boolean {
  if (state.dig) {
    return state.dig.helperIds.includes(member.id);
  }
  return state.brawl?.fighters.some((fighter) => fighter.crewId === member.id) ?? false;
}
