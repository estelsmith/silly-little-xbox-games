import { Actor, Label, type Scene } from "excalibur";
import { prebakeArt } from "../art/artRegistry.ts";
import type { InkName } from "../art/palette.ts";
import type { GameState, PhaseId, Point, RunState, SimEvent } from "../contracts.ts";
import { VIEW_H, VIEW_W } from "../contracts.ts";
import { digGroundY } from "../simulation/dig.ts";
import { WATERLINE_Y } from "../simulation/frames.ts";
import { walkerLocal } from "../simulation/nav.ts";
import { ActorsView } from "./actorsView.ts";
import { artForPhase } from "./artForPhase.ts";
import { BrawlView } from "./brawlView.ts";
import { digScroll, DigView, moundX } from "./digView.ts";
import { DuelView } from "./duelView.ts";
import { FloatingTexts } from "./entityPools.ts";
import { MeterBatch } from "./meterBatch.ts";
import { RaftView } from "./raftView.ts";
import { SailingView } from "./sailingView.ts";
import { ScrapBatch } from "./scrapBatch.ts";
import { SeaView } from "./seaView.ts";
import { ShoreView } from "./shoreView.ts";
import { ViewClock } from "./viewClock.ts";

const SCRAP_SLOTS = 80;
const TEXT_SLOTS = 12;
const METER_SLOTS = 24;
const SHAKE_MAX = 6;
/** A hit holds the knocked view for a moment. Only the picture waits, never the game. */
const HOLD_SEC = 0.05;

const SPLINTERS: readonly InkName[] = ["straw", "mustard", "ink", "coral"];
const PAPER: readonly InkName[] = ["cream", "straw"];
const FEATHERS: readonly InkName[] = ["cream", "foam"];
const PULP: readonly InkName[] = ["coral", "cream", "mustard"];
const SPARKS: readonly InkName[] = ["mustard", "straw"];

/** All the parts of a built world. They live and die together. */
interface Views {
  readonly sea: SeaView;
  readonly shore: ShoreView;
  readonly raft: RaftView;
  readonly actors: ActorsView;
  readonly duel: DuelView;
  readonly sailing: SailingView;
  readonly brawl: BrawlView;
  readonly dig: DigView;
  readonly meters: MeterBatch;
  readonly scraps: ScrapBatch;
  readonly texts: FloatingTexts;
}

/**
 * Draws a `GameState`. It reads the state and never changes it, and it makes no actors after
 * `build`. It also owns the camera's position, which only ever moves for a shake.
 */
export class WorldView {
  private views: Views | null = null;
  private owned: readonly Actor[] = [];
  private readonly clock = new ViewClock();
  private readonly spot: Point = { x: 0, y: 0 };
  private shakes = true;
  private shake = 0;
  private holdSec = 0;
  private scrollX = 0;
  private bakedPhase: PhaseId | null = null;
  private bakedRun: RunState | null = null;
  private bakedCrew = 0;

  constructor(private readonly scene: Scene) {}

  build(): void {
    if (this.views) {
      return;
    }
    const { scene } = this;
    const before = new Set<unknown>(scene.actors);
    const sea = new SeaView(scene);
    const raft = new RaftView(scene);
    this.views = {
      sea,
      raft,
      shore: new ShoreView(scene, raft),
      actors: new ActorsView(raft, scene),
      duel: new DuelView(scene),
      sailing: new SailingView(scene, raft),
      brawl: new BrawlView(scene, raft),
      dig: new DigView(scene),
      meters: new MeterBatch(scene, METER_SLOTS, 25.5),
      scraps: new ScrapBatch(scene, SCRAP_SLOTS, 26),
      texts: new FloatingTexts(scene, TEXT_SLOTS, 28),
    };
    this.owned = scene.actors.filter((actor) => !before.has(actor) && actor.parent === null);
    this.bakedPhase = null;
    this.scrollX = 0;
    this.clearVfx();
  }

  sync(state: GameState, viewDtSec: number): void {
    const { views, clock } = this;
    if (!views) {
      return;
    }
    clock.advance(viewDtSec);
    this.bakeAhead(state);

    const scrollX = state.dig ? digScroll(state.dig) : 0;
    views.scraps.shift(this.scrollX - scrollX);
    this.scrollX = scrollX;

    views.meters.begin();
    views.sea.sync(state, clock, scrollX);
    views.raft.sync(state, clock, scrollX);
    views.shore.sync(state, clock);
    views.actors.sync(state, clock, views.meters);
    views.duel.sync(state, clock, views.meters);
    views.sailing.sync(state, clock);
    views.brawl.sync(state, clock, views.meters);
    views.dig.sync(state, clock, scrollX, views.meters);
    views.scraps.step(clock.dt);
    views.texts.step(clock.dt);
    this.syncCamera();
  }

  handleEvents(events: readonly SimEvent[], state: GameState): void {
    for (const event of events) {
      this.views?.actors.handleEvent(event);
      this.handleEvent(event, state);
    }
  }

  setMotion(shake: boolean, wobble: boolean): void {
    this.shakes = shake;
    this.clock.wobble = wobble;
    if (!shake) {
      this.shake = 0;
      this.syncCamera();
    }
  }

  /** Freezes wobble, water scroll, sway and particles at a fixed clock for screenshots. */
  setFixedClock(sec: number | null): void {
    this.clock.fix(sec);
  }

  clearVfx(): void {
    this.views?.scraps.clear();
    this.views?.texts.clear();
    this.views?.actors.clearBubbles();
    this.views?.duel.calm();
    this.shake = 0;
    this.holdSec = 0;
    this.syncCamera();
  }

  /** What is on show right now, plus `actors`: every entity the world owns, shown or parked. */
  getCounts(): Readonly<Record<string, number>> {
    const { views } = this;
    if (!views) {
      return { actors: 0 };
    }
    return {
      actors: this.owned.reduce((sum, actor) => sum + 1 + actor.children.length, 0),
      parts: views.raft.active,
      ...views.actors.counts,
      ...views.duel.counts,
      flotsam: views.sailing.active,
      fighters: views.brawl.active,
      island: views.dig.active,
      guests: views.shore.active,
      meters: views.meters.active,
      scraps: views.scraps.active,
      texts: views.texts.active,
    };
  }

  dispose(): void {
    if (!this.views) {
      return;
    }
    this.clearVfx();
    for (const actor of this.owned) {
      release(actor);
      for (const child of actor.children) {
        release(child);
      }
      this.scene.world.remove(actor, false);
    }
    this.owned = [];
    this.views = null;
    this.bakedRun = null;
    this.clock.fix(null);
  }

  /** Prints everything a phase can show before its first frame, so nothing bakes mid-action. */
  private bakeAhead(state: GameState): void {
    const { phase, run } = state;
    const crewSize = run.crew.length;
    if (phase !== this.bakedPhase || run !== this.bakedRun || crewSize !== this.bakedCrew) {
      this.bakedPhase = phase;
      this.bakedRun = run;
      this.bakedCrew = crewSize;
      prebakeArt(artForPhase(state));
    }
  }

  private syncCamera(): void {
    const { pos } = this.scene.camera;
    let dx = 0;
    let dy = 0;
    if (this.shake > 0.05) {
      if (this.holdSec > 0) {
        this.holdSec -= this.clock.dt;
      } else {
        this.shake *= Math.exp(-9 * this.clock.dt);
      }
      dx = Math.sin(this.clock.sec * 61) * this.shake;
      dy = Math.cos(this.clock.sec * 47) * this.shake;
    } else {
      this.shake = 0;
    }
    if (pos.x !== VIEW_W / 2 + dx || pos.y !== VIEW_H / 2 + dy) {
      pos.setTo(VIEW_W / 2 + dx, VIEW_H / 2 + dy);
    }
  }

  private kick(strength: number): void {
    if (this.shakes && !this.clock.isFixed) {
      this.shake = Math.min(SHAKE_MAX, Math.max(this.shake, strength));
      this.holdSec = HOLD_SEC;
    }
  }

  private handleEvent(event: SimEvent, state: GameState): void {
    const { views } = this;
    // A fixed clock would leave scraps hanging in the air.
    if (!views || (this.clock.isFixed && event.type !== "phaseChanged")) {
      return;
    }
    const { scraps } = views;
    switch (event.type) {
      case "phaseChanged":
        this.enterPhase(event.to);
        return;
      case "shotFired":
        scraps.paper(event.x, event.y, event.heavy ? 8 : 5, PAPER, 130);
        return;
      case "shotLanded":
        this.landShot(event);
        return;
      case "partChanged":
        this.changePart(event);
        return;
      case "patchTick":
        if (views.raft.partCentre(event.partId, this.spot)) {
          scraps.paper(this.spot.x, this.spot.y, 3, SPARKS, 120);
        }
        return;
      case "gunJammed":
        if (views.raft.partCentre(event.partId, this.spot)) {
          scraps.paper(this.spot.x, this.spot.y, 9, FEATHERS, 160);
        }
        return;
      case "ate":
        this.crumbs(state, event.crewId);
        return;
      case "wentSoggy":
        this.splash(event.x - this.scrollX, WATERLINE_Y + 8, 12);
        return;
      case "popped":
        scraps.paper(event.x - this.scrollX, event.y - 24, 6, PAPER, 120);
        return;
      case "hookCaught":
      case "hookMissed":
        this.splash(event.x, WATERLINE_Y + 6, event.type === "hookCaught" ? 7 : 4);
        return;
      case "gained":
        this.showGain(event, state);
        return;
      case "blow":
        this.landBlow(event);
        return;
      case "splash":
        this.splash(event.x - this.scrollX, Math.max(event.y, WATERLINE_Y), 12);
        return;
      case "boardersIncoming":
        views.raft.toWorld(620, -40, this.spot);
        this.splash(this.spot.x, WATERLINE_Y + 6, 14);
        return;
      case "finaleStage":
        if (event.stage > 0) {
          this.kick(SHAKE_MAX);
          scraps.paper(860, 500, 12, SPLINTERS, 260);
          scraps.paper(1060, 500, 12, SPLINTERS, 260);
        }
        return;
      case "pullFilled":
        this.kick(SHAKE_MAX);
        this.splash(300, WATERLINE_Y, 16);
        return;
      case "chestDug":
        this.showChest(event.good, event.x, state);
        return;
      default:
    }
  }

  private enterPhase(to: PhaseId): void {
    this.clearVfx();
    if (to === "harbour" || to === "result") {
      this.kick(2);
    }
  }

  private landShot(event: Extract<SimEvent, { type: "shotLanded" }>): void {
    const { views } = this;
    if (!views) {
      return;
    }
    const { x, y, heavy } = event;
    switch (event.surface) {
      case "water":
        this.splash(x, y + 6, heavy ? 12 : 8);
        return;
      case "rival":
        views.duel.strike(x, heavy);
        views.scraps.paper(x, y, heavy ? 14 : 9, PULP, 220);
        views.texts.show(`-${String(Math.round(event.damage))}`, x, y - 78);
        this.kick(heavy ? 3.5 : 1.8);
        return;
      default:
        views.scraps.paper(x, y, heavy ? 14 : 9, SPLINTERS, 220);
        this.kick(heavy ? 5 : 3.2);
    }
  }

  private changePart(event: Extract<SimEvent, { type: "partChanged" }>): void {
    const { views } = this;
    if (!views || event.change === "placed" || !views.raft.partCentre(event.partId, this.spot)) {
      return;
    }
    const { x, y } = this.spot;
    switch (event.change) {
      case "removed":
        views.scraps.paper(x, y, 8, PAPER, 150);
        return;
      case "sealed":
        views.scraps.paper(x, y, 9, SPARKS, 180);
        return;
      case "holed":
        this.splash(x, y, 12);
        this.kick(SHAKE_MAX);
        return;
      default:
        views.scraps.paper(x, y, 18, SPLINTERS, 260);
        this.kick(5);
    }
  }

  private landBlow(event: Extract<SimEvent, { type: "blow" }>): void {
    const big = event.heavy || event.knockedOut;
    this.views?.scraps.paper(
      event.x - this.scrollX,
      event.y - 26,
      big ? 10 : 4,
      FEATHERS,
      big ? 230 : 140,
    );
    if (big) {
      this.kick(event.knockedOut ? 3 : 2.4);
    }
  }

  private splash(x: number, y: number, count: number): void {
    const night = this.views?.sea.scenery === "lights";
    this.views?.scraps.water(x, y, count, night ? "straw" : "foam");
  }

  private crumbs(state: GameState, crewId: number): void {
    const member = state.run.crew.find((item) => item.id === crewId);
    if (member && this.views) {
      walkerLocal(member.walker, this.spot);
      this.views.raft.toWorld(this.spot.x, this.spot.y - 36, this.spot);
      this.views.scraps.paper(this.spot.x, this.spot.y, 5, SPARKS, 100);
    }
  }

  /** Written over the captain, where the eyes already are. */
  private showGain(event: Extract<SimEvent, { type: "gained" }>, state: GameState): void {
    const { views } = this;
    if (!views || state.phase === "harbour" || state.phase === "chart") {
      return;
    }
    const words = [
      gainWords(event.pips, Math.abs(event.pips) === 1 ? "pip" : "pips"),
      gainWords(event.scrap, "scrap"),
      gainWords(event.grub, "grub"),
    ].filter((word) => word !== "");
    if (words.length === 0) {
      return;
    }
    this.captainSpot(state);
    const loss = event.pips + event.scrap + event.grub < 0;
    views.texts.show(words.join("  "), this.spot.x, this.spot.y - 104, loss);
  }

  private showChest(good: boolean, spotX: number, state: GameState): void {
    const { views } = this;
    if (!views || !state.dig) {
      return;
    }
    const x = moundX(spotX);
    const y = digGroundY(state.dig, x);
    views.scraps.paper(x - this.scrollX, y - 12, 16, SPARKS, 240);
    views.texts.show(good ? "A chest!" : "A boot.", x - this.scrollX, y - 130, !good);
  }

  private captainSpot(state: GameState): void {
    const { views, spot } = this;
    if (state.dig && views) {
      spot.x = views.dig.captainSpot.x - this.scrollX;
      spot.y = views.dig.captainSpot.y;
      return;
    }
    walkerLocal(state.captain.walker, spot);
    views?.raft.toWorld(spot.x, spot.y, spot);
  }
}

function gainWords(amount: number, name: string): string {
  return amount === 0 ? "" : `${amount > 0 ? "+" : ""}${String(amount)} ${name}`;
}

function release(entity: unknown): void {
  if (!(entity instanceof Actor)) {
    return;
  }
  entity.graphics.isVisible = false;
  if (!(entity instanceof Label)) {
    entity.graphics.onPostDraw = null;
    entity.graphics.remove("default");
  }
}
