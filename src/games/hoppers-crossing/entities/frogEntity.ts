import { Actor, CollisionType, vec } from "excalibur";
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
  actor.graphics.use(getFrogGraphic(false, false));

  return actor;
}
