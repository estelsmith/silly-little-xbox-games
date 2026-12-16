import { Actor, CollisionType, vec } from "excalibur";
import { HazardComponent, type RoadHazardKind } from "../components/hazardComponent.ts";
import { getHazardGraphic } from "./vehicleGraphics.ts";

export interface RoadHazardSpawnOptions {
  readonly kind: RoadHazardKind;
  readonly x: number;
  readonly y: number;
  readonly radius?: number;
  readonly lifetimeSec?: number;
}

export function createHazardEntity(options: RoadHazardSpawnOptions): Actor {
  const isSmoke = options.kind === "smoke_cloud";
  const actor = new Actor({
    name: `highway-hazard-${options.kind}`,
    pos: vec(options.x, options.y),
    z: isSmoke ? 19 : 6,
    collisionType: CollisionType.PreventCollision,
  });
  actor.graphics.use(getHazardGraphic(options.kind));
  actor.addComponent(
    new HazardComponent({
      kind: options.kind,
      radius: options.radius ?? (isSmoke ? 48 : 30),
      lifetimeSec: options.lifetimeSec ?? (isSmoke ? 2.4 : 4.5),
      scrollFactor: isSmoke ? 0.58 : 1,
    }),
  );
  return actor;
}

export function configureHazardEntity(actor: Actor, options: RoadHazardSpawnOptions): void {
  const isSmoke = options.kind === "smoke_cloud";
  const radius = options.radius ?? (isSmoke ? 48 : 30);
  const lifetimeSec = options.lifetimeSec ?? (isSmoke ? 2.4 : 4.5);

  actor.name = `highway-hazard-${options.kind}`;
  actor.pos.setTo(options.x, options.y);
  actor.vel.setTo(0, 0);
  actor.rotation = 0;
  actor.angularVelocity = 0;
  actor.scale.setTo(1, 1);
  actor.z = isSmoke ? 19 : 6;
  actor.graphics.opacity = 1;
  actor.graphics.isVisible = true;
  const nextGraphic = getHazardGraphic(options.kind);
  if (actor.graphics.current !== nextGraphic) {
    actor.graphics.use(nextGraphic);
  }

  const comp = actor.get(HazardComponent);
  comp.reconfigure({
    kind: options.kind,
    radius,
    lifetimeSec,
    scrollFactor: isSmoke ? 0.58 : 1,
  });
}
