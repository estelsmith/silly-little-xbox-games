import { type Actor, BoundingBox, type ExcaliburGraphicsContext, type Scene } from "excalibur";
import { VecPool } from "../../../shared/vecPool.ts";
import { useArt } from "../art/artRegistry.ts";
import { FLOTSAM_SLOTS } from "../config.ts";
import type { ArtId, FlotsamKind, GameState, Point } from "../contracts.ts";
import { WATERLINE_Y } from "../simulation/frames.ts";
import { walkerLocal } from "../simulation/nav.ts";
import {
  createDrawnActor,
  createSprite,
  paint,
  pose,
  setVisible,
  SpritePool,
} from "./entityPools.ts";
import type { RaftView } from "./raftView.ts";
import type { ViewClock } from "./viewClock.ts";

const FLOTSAM_ART: Readonly<Record<FlotsamKind, ArtId>> = {
  crate: "prop/crate",
  plank: "prop/plank",
  fruit: "prop/driftFruit",
};
const FLOTSAM_STAMP: Readonly<Record<FlotsamKind, number>> = { crate: 0, plank: 1, fruit: 2 };
const ROPE_PARTS = 8;
const PAW_ABOVE_FEET = 40;
const SHORT_THROW = 120;

/** Things drifting past on a leg, and the umbrella handle that fetches them. */
export class SailingView {
  private readonly flotsam: SpritePool;
  private readonly hook: Actor;
  private readonly rope: Actor;
  private readonly knots = new VecPool(ROPE_PARTS * 4);
  private readonly paw: Point = { x: 0, y: 0 };
  private readonly tip: Point = { x: 0, y: 0 };

  constructor(
    scene: Scene,
    private readonly raft: RaftView,
  ) {
    this.flotsam = new SpritePool(scene, "flotsam", FLOTSAM_SLOTS, 19.6);
    this.rope = createDrawnActor(scene, "rope", 21, new BoundingBox(0, 0, 1280, 720), (ctx) => {
      this.drawRope(ctx);
    });
    this.hook = createSprite(scene, "hook", 21.1);
    setVisible(this.rope, false);
  }

  get active(): number {
    return this.flotsam.active;
  }

  sync(state: GameState, clock: ViewClock): void {
    const { sailing } = state;
    this.flotsam.begin();
    if (sailing) {
      sailing.flotsam.forEach((item, index) => {
        const actor = item.active ? this.flotsam.next() : null;
        if (!actor) {
          return;
        }
        if (this.flotsam.isStale(FLOTSAM_STAMP[item.kind])) {
          useArt(actor, FLOTSAM_ART[item.kind]);
        }
        const bob = item.hooked ? 0 : Math.sin(clock.sec * 2.4 + index) * 4;
        const rock = Math.sin(clock.sec * 1.9 + index * 2) * 0.12;
        pose(actor, item.x, item.y - 4 + bob, 1, rock);
      });
    }
    this.flotsam.end();
    this.syncHook(state);
  }

  private syncHook(state: GameState): void {
    const { captain, sailing } = state;
    const { hook, walker } = captain;
    const thrown = sailing !== null && hook.active;
    setVisible(this.hook, thrown);
    setVisible(this.rope, thrown);
    if (!thrown) {
      return;
    }
    walkerLocal(walker, this.paw);
    this.raft.toWorld(this.paw.x + 16 * walker.facing, this.paw.y - PAW_ABOVE_FEET, this.paw);
    const item = sailing.flotsam[hook.flotsamIndex];
    const endX = item ? item.x : this.paw.x + SHORT_THROW * walker.facing;
    const endY = item ? item.y - 10 : WATERLINE_Y;
    // On the way back the simulation reels the catch in, so the hook just stays on it.
    const share = item && hook.returning ? 1 : hook.t;
    this.tip.x = this.paw.x + (endX - this.paw.x) * share;
    this.tip.y =
      this.paw.y + (endY - this.paw.y) * share - (hook.returning ? 0 : Math.sin(share * 3) * 40);
    useArt(this.hook, "prop/hook");
    pose(this.hook, this.tip.x, this.tip.y + 14, 0.9, 0, this.tip.x > this.paw.x);
  }

  private drawRope(ctx: ExcaliburGraphicsContext): void {
    this.knots.reset();
    const { paw, tip } = this;
    const sag = Math.min(40, Math.abs(tip.x - paw.x) * 0.12);
    for (let i = 0; i < ROPE_PARTS; i += 1) {
      const a = i / ROPE_PARTS;
      const b = (i + 1) / ROPE_PARTS;
      const from = this.knots.next(
        paw.x + (tip.x - paw.x) * a,
        paw.y + (tip.y - paw.y) * a + 4 * sag * a * (1 - a),
      );
      const to = this.knots.next(
        paw.x + (tip.x - paw.x) * b,
        paw.y + (tip.y - paw.y) * b + 4 * sag * b * (1 - b),
      );
      ctx.drawLine(from, to, paint("ink"), 6);
      ctx.drawLine(from, to, paint("cream"), 2.4);
    }
  }
}
