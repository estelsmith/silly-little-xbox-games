import {
  Actor,
  BoundingBox,
  CollisionType,
  Color,
  vec,
  type ExcaliburGraphicsContext,
} from "excalibur";
import { optimizeStaticActor } from "../../../shared/poolable.ts";
import { HIGHWAY_HEIGHT, HIGHWAY_WIDTH } from "../config.ts";
import type { HighwayMatchState } from "../state/matchState.ts";

const EDGE_THICKNESS = 28;
const SIDE_HEIGHT = HIGHWAY_HEIGHT - EDGE_THICKNESS * 2;
const COLOR_DAMAGE = Color.fromHex("#ef4444");
const COLOR_DOCK = Color.fromHex("#4ade80");
const POS_TOP = vec(0, 0);
const POS_BOTTOM = vec(0, HIGHWAY_HEIGHT - EDGE_THICKNESS);
const POS_LEFT = vec(0, EDGE_THICKNESS);
const POS_RIGHT = vec(HIGHWAY_WIDTH - EDGE_THICKNESS, EDGE_THICKNESS);

export function createHighwayVignetteEntity(state: HighwayMatchState): Actor {
  const actor = new Actor({
    name: "highway-vignette",
    pos: vec(0, 0),
    z: 45,
    collisionType: CollisionType.PreventCollision,
  });
  optimizeStaticActor(actor);
  actor.graphics.localBounds = BoundingBox.fromDimension(HIGHWAY_WIDTH, HIGHWAY_HEIGHT, vec(0, 0));

  actor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
    if (state.damageFlashAlpha > 0.01) {
      ctx.save();
      ctx.opacity = Math.min(0.55, state.damageFlashAlpha);
      ctx.drawRectangle(POS_TOP, HIGHWAY_WIDTH, EDGE_THICKNESS, COLOR_DAMAGE);
      ctx.drawRectangle(POS_BOTTOM, HIGHWAY_WIDTH, EDGE_THICKNESS, COLOR_DAMAGE);
      ctx.drawRectangle(POS_LEFT, EDGE_THICKNESS, SIDE_HEIGHT, COLOR_DAMAGE);
      ctx.drawRectangle(POS_RIGHT, EDGE_THICKNESS, SIDE_HEIGHT, COLOR_DAMAGE);
      ctx.restore();
    }

    if (state.dockingFlashAlpha > 0.01) {
      ctx.save();
      ctx.opacity = Math.min(0.45, state.dockingFlashAlpha);
      ctx.drawRectangle(POS_TOP, HIGHWAY_WIDTH, EDGE_THICKNESS, COLOR_DOCK);
      ctx.drawRectangle(POS_BOTTOM, HIGHWAY_WIDTH, EDGE_THICKNESS, COLOR_DOCK);
      ctx.drawRectangle(POS_LEFT, EDGE_THICKNESS, SIDE_HEIGHT, COLOR_DOCK);
      ctx.drawRectangle(POS_RIGHT, EDGE_THICKNESS, SIDE_HEIGHT, COLOR_DOCK);
      ctx.restore();
    }
  };

  return actor;
}
