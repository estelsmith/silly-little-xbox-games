import type { Actor, Scene } from "excalibur";
import { type AnyArtId, useArt } from "../art/artRegistry.ts";
import { MAX_CREW } from "../config.ts";
import type { GameState, OddityId } from "../contracts.ts";
import { CELL } from "../contracts.ts";
import { nextAnimal, striding } from "./animalSprite.ts";
import { groundedY } from "./digView.ts";
import { createSprite, pose, setVisible, SpritePool } from "./entityPools.ts";
import { GroundStrip } from "./groundStrip.ts";
import { RAFT_MID, type RaftView } from "./raftView.ts";
import type { ViewClock } from "./viewClock.ts";

/** Top of the quay: level with our lowest deck, so the gangplank lies flat. */
const QUAY_Y = 432;
const QUAY_TILES = 4;
const QUAY_EDGE = QUAY_TILES * CELL;
const PLANK_W = 256;
const CANDIDATE_XS: readonly number[] = [58, 128, 198];

const STOPPER_X = 146;
const STOPPER_Y = 470;
/** Where people stand on the stopper's top. */
const STOPPER_TOP = 434;

const ODDITY_ART: Readonly<Record<OddityId, AnyArtId>> = {
  wardrobeGuest: "part/wardrobe/whole",
  gooseToll: "prop/goose",
  lonelyKeeper: "prop/bellBuoy",
  notBees: "prop/crate",
};
/** World y of each oddity's anchor while afloat. */
const ODDITY_Y: Readonly<Record<OddityId, number>> = {
  wardrobeGuest: 566,
  gooseToll: 494,
  lonelyKeeper: 496,
  notBees: 532,
};
const ODDITY_X = 1130;

/** Set dressing for the quiet moments: the quay, whatever floats up beside us, and the endings. */
export class ShoreView {
  private readonly quay: GroundStrip;
  private readonly plank: Actor;
  private readonly hedge: Actor;
  private readonly crates: SpritePool;
  private readonly guests: SpritePool;
  private readonly oddity: Actor;
  private readonly perch: Actor;
  private readonly stopper: Actor;

  constructor(
    scene: Scene,
    private readonly raft: RaftView,
  ) {
    this.hedge = createSprite(scene, "quay-hedge", 11.5);
    this.quay = new GroundStrip(scene, "quay", 12, QUAY_EDGE);
    for (let tile = 0; tile < QUAY_TILES; tile += 1) {
      this.quay.tops.push(QUAY_Y);
    }
    setVisible(this.quay.actor, false);
    this.crates = new SpritePool(scene, "quay-crate", 2, 12.2);
    this.stopper = createSprite(scene, "great-stopper", 12);
    this.plank = createSprite(scene, "gangplank", 16.8);
    this.perch = createSprite(scene, "oddity-perch", 18.8);
    this.oddity = createSprite(scene, "oddity", 19);
    this.guests = new SpritePool(scene, "guest", MAX_CREW + 1, 19);
  }

  get active(): number {
    return this.guests.active;
  }

  sync(state: GameState, clock: ViewClock): void {
    this.guests.begin();
    this.syncQuay(state, clock);
    this.syncOddity(state, clock);
    this.syncEnding(state, clock);
    this.guests.end();
  }

  private syncQuay(state: GameState, clock: ViewClock): void {
    const { harbour } = state;
    const moored = harbour !== null;
    setVisible(this.quay.actor, moored);
    setVisible(this.hedge, moored);
    // The plank would lie across the building grid.
    setVisible(this.plank, moored && state.overlay !== "build");
    this.crates.begin();
    if (harbour) {
      useArt(this.hedge, "prop/hedge");
      pose(this.hedge, 74, groundedY("hedge", QUAY_Y) + 8);
      this.stack("prop/crate", 236, 0);
      this.stack("prop/chest", 238, 52);
      this.placePlank(state);
      harbour.candidates.forEach((candidate, index) => {
        if (!candidate.hired) {
          const x = CANDIDATE_XS[index] ?? 0;
          this.guest(candidate.species, x, QUAY_Y, index, clock, false);
        }
      });
    }
    this.crates.end();
  }

  private stack(id: "prop/crate" | "prop/chest", x: number, height: number): void {
    const actor = this.crates.next();
    if (actor) {
      useArt(actor, id);
      const y = groundedY(id === "prop/crate" ? "crate" : "chest", QUAY_Y - height * 0.8, 0.8);
      pose(actor, x, y, 0.8);
    }
  }

  /** From the quay to our left-most deck, however wide the raft has grown. */
  private placePlank(state: GameState): void {
    let col = Infinity;
    for (const part of state.run.raft.parts) {
      if (part.row === 1) {
        col = Math.min(col, part.col);
      }
    }
    if (!Number.isFinite(col)) {
      setVisible(this.plank, false);
      return;
    }
    const { frame } = this.raft;
    const to = frame.x + (col * CELL - RAFT_MID) * frame.scale + 18;
    useArt(this.plank, "prop/gangplank");
    const stretch = Math.max(1, (to - (QUAY_EDGE - 10)) / PLANK_W);
    this.plank.scale.setTo(stretch, 1);
    this.plank.pos.setTo(to - (PLANK_W * stretch) / 2, QUAY_Y + 9);
  }

  private syncOddity(state: GameState, clock: ViewClock): void {
    const { oddity } = state;
    setVisible(this.oddity, oddity !== null);
    setVisible(this.perch, oddity?.id === "gooseToll");
    if (!oddity) {
      return;
    }
    const bob = Math.sin(clock.sec * 1.5) * 4;
    const rock = Math.sin(clock.sec * 1.1) * 0.05;
    useArt(this.oddity, ODDITY_ART[oddity.id]);
    const x = oddity.id === "wardrobeGuest" ? ODDITY_X - CELL / 2 : ODDITY_X;
    pose(this.oddity, x, ODDITY_Y[oddity.id] + bob, 1, rock, oddity.id === "gooseToll");
    if (oddity.id === "gooseToll") {
      // An official raft: one plank.
      useArt(this.perch, "prop/plank");
      pose(this.perch, ODDITY_X, 540 + bob, 1.3, rock);
    }
  }

  private syncEnding(state: GameState, clock: ViewClock): void {
    const { result } = state;
    const won = result?.outcome === "won";
    setVisible(this.stopper, won);
    if (won) {
      useArt(this.stopper, "prop/stopper");
      pose(this.stopper, STOPPER_X, STOPPER_Y);
      state.run.crew.forEach((member, index) => {
        const x = STOPPER_X + 72 - index * 38;
        const hop = Math.abs(Math.sin(clock.sec * 4 + index * 1.3)) * 14;
        this.guest(member.species, x, STOPPER_TOP - 8 - hop, index + 1, clock, index % 2 === 0);
      });
      this.guest("captain", STOPPER_X - 76, STOPPER_TOP + 2, 0, clock, false);
    } else if (result) {
      // Adrift on a cork-coloured crate, hat still on.
      useArt(this.oddity, "prop/crate");
      setVisible(this.oddity, true);
      const bob = Math.sin(clock.sec * 1.3) * 5;
      pose(this.oddity, 150, 540 + bob, 1.3, Math.sin(clock.sec) * 0.06);
      this.guest("captain", 150, 508 + bob, 0, clock, false);
    }
  }

  private guest(
    who: Parameters<typeof nextAnimal>[1],
    x: number,
    y: number,
    index: number,
    clock: ViewClock,
    flip: boolean,
  ): void {
    const actor = nextAnimal(
      this.guests,
      who,
      striding(false, false),
      false,
      false,
      clock.pull(index),
      clock.sec,
    );
    if (actor) {
      pose(actor, x, y, 1.05, 0, flip);
    }
  }
}
