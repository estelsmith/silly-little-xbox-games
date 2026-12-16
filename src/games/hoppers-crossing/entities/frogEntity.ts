import { Actor, CollisionType, vec } from "excalibur";
import { optimizeStaticActor } from "../../../shared/poolable.ts";
import { FrogComponent } from "../components/frogComponent.ts";
import {
  ROW_START,
  START_COL,
  getColCenterX,
  getRowCenterY,
  type FacingDirection,
} from "../config.ts";
import { getFrogGraphic } from "./crossingGraphics.ts";

export function facingToRadians(facing: FacingDirection): number {
  switch (facing) {
    case "up":
      return 0;
    case "right":
      return Math.PI / 2;
    case "down":
      return Math.PI;
    case "left":
      return -Math.PI / 2;
  }
}

export function syncFrogGraphic(
  actor: Actor,
  frog: FrogComponent,
  carryingLadyFrog: boolean,
  force = false,
): void {
  const mask = (frog.isHopping ? 1 : 0) | (carryingLadyFrog ? 2 : 0);
  if (force || frog.lastGraphicMask !== mask) {
    frog.lastGraphicMask = mask;
    actor.graphics.use(getFrogGraphic(frog.isHopping, carryingLadyFrog));
  }
}

export function resetFrogEntityToStart(
  actor: Actor,
  frog: FrogComponent,
  forceGraphic = false,
): void {
  const startX = getColCenterX(START_COL);
  const startY = getRowCenterY(ROW_START);
  actor.pos.setTo(startX, startY);
  actor.scale.setTo(1, 1);
  actor.rotation = 0;
  actor.graphics.isVisible = true;
  frog.resetToStart(startX, startY);
  syncFrogGraphic(actor, frog, false, forceGraphic);
}

export function createFrogEntity(): Actor {
  const startX = getColCenterX(START_COL);
  const startY = getRowCenterY(ROW_START);

  const actor = new Actor({
    name: "hoppers-player-frog",
    pos: vec(startX, startY),
    width: 44,
    height: 44,
    z: 22,
    collisionType: CollisionType.PreventCollision,
  });

  const frogComp = new FrogComponent();
  frogComp.resetToStart(startX, startY);
  actor.addComponent(frogComp);
  syncFrogGraphic(actor, frogComp, false, true);
  optimizeStaticActor(actor);

  return actor;
}
