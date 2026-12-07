import { Actor, CollisionType, vec } from "excalibur";
import { LaneObjectComponent, type LaneObjectConfig } from "../components/laneObjectComponent.ts";
import { getRowCenterY } from "../config.ts";
import {
  getCrocodileGraphic,
  getLadyFrogGraphic,
  getLogGraphic,
  getSnakeGraphic,
  getTurtleGroupGraphic,
  getVehicleGraphic,
} from "./crossingGraphics.ts";

function getZForCategory(category: LaneObjectConfig["category"]): number {
  switch (category) {
    case "log":
    case "turtle":
    case "croc":
      return 10;
    case "snake":
    case "lady_frog":
      return 16;
    case "vehicle":
      return 18;
  }
}

export function configureLaneObjectEntity(actor: Actor, x: number, config: LaneObjectConfig): void {
  const y = getRowCenterY(config.row);
  actor.name = `hoppers-${config.category}-r${String(config.row)}`;
  actor.pos.setTo(x, y);
  actor.z = getZForCategory(config.category);
  actor.graphics.isVisible = true;
  const comp = actor.get(LaneObjectComponent);
  comp.reconfigure(config);
  syncLaneObjectGraphic(actor, comp);
}

export function createLaneObjectEntity(x: number, config: LaneObjectConfig): Actor {
  const y = getRowCenterY(config.row);
  const actor = new Actor({
    name: `hoppers-${config.category}-r${String(config.row)}`,
    pos: vec(x, y),
    width: config.width,
    height: config.height,
    z: getZForCategory(config.category),
    collisionType: CollisionType.PreventCollision,
  });

  const comp = new LaneObjectComponent(config);
  actor.addComponent(comp);
  syncLaneObjectGraphic(actor, comp);

  return actor;
}

export function syncLaneObjectGraphic(actor: Actor, comp: LaneObjectComponent): void {
  if (comp.category === "vehicle" && comp.vehicleKind) {
    const key = `v:${comp.vehicleKind}:${String(comp.direction)}`;
    if (comp.lastGraphicKey !== key) {
      comp.lastGraphicKey = key;
      actor.graphics.use(
        getVehicleGraphic(comp.vehicleKind, comp.width, comp.height, comp.direction),
      );
    }
    return;
  }

  if (comp.category === "log") {
    const key = `log:${String(Math.round(comp.width))}`;
    if (comp.lastGraphicKey !== key) {
      comp.lastGraphicKey = key;
      actor.graphics.use(getLogGraphic(comp.width, comp.height));
    }
    return;
  }

  if (comp.category === "turtle") {
    const count: 2 | 3 = comp.platformKind === "turtles_3" ? 3 : 2;
    const key = `t:${String(count)}:${String(comp.direction)}:${comp.diveState}`;
    if (comp.lastGraphicKey !== key) {
      comp.lastGraphicKey = key;
      actor.graphics.use(
        getTurtleGroupGraphic(count, comp.width, comp.height, comp.direction, comp.diveState),
      );
    }
    return;
  }

  if (comp.category === "croc") {
    const key = `c:${String(comp.direction)}:${comp.jawsOpen ? "open" : "closed"}`;
    if (comp.lastGraphicKey !== key) {
      comp.lastGraphicKey = key;
      actor.graphics.use(
        getCrocodileGraphic(comp.width, comp.height, comp.direction, comp.jawsOpen),
      );
    }
    return;
  }

  if (comp.category === "snake") {
    const key = `s:${String(comp.patrolDir)}`;
    if (comp.lastGraphicKey !== key) {
      comp.lastGraphicKey = key;
      actor.graphics.use(getSnakeGraphic(comp.patrolDir));
    }
    return;
  }

  if (comp.category === "lady_frog") {
    const key = "lady";
    if (comp.lastGraphicKey !== key) {
      comp.lastGraphicKey = key;
      actor.graphics.use(getLadyFrogGraphic());
    }
  }
}
