import { Actor, CollisionType, vec } from "excalibur";
import {
  ProjectileComponent,
  type HighwayProjectileKind,
} from "../components/projectileComponent.ts";
import { getProjectileGraphic } from "./vehicleGraphics.ts";

export interface HighwayProjectileSpawnOptions {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly kind: HighwayProjectileKind;
  readonly faction: "player" | "enemy";
  readonly damage: number;
  readonly radius: number;
  readonly lifetimeSec: number;
  readonly blastRadius?: number;
}

export function createProjectileEntity(options: HighwayProjectileSpawnOptions): Actor {
  const actor = new Actor({
    name: `highway-proj-${options.kind}`,
    pos: vec(options.x, options.y),
    vel: vec(options.vx, options.vy),
    z: options.kind === "rocket" ? 21 : 20,
    collisionType: CollisionType.PreventCollision,
  });
  actor.graphics.use(getProjectileGraphic(options.kind));
  actor.addComponent(
    new ProjectileComponent({
      kind: options.kind,
      faction: options.faction,
      damage: options.damage,
      radius: options.radius,
      lifetimeSec: options.lifetimeSec,
      blastRadius: options.blastRadius,
    }),
  );
  return actor;
}

export function configureProjectileEntity(
  actor: Actor,
  options: HighwayProjectileSpawnOptions,
): void {
  actor.name = `highway-proj-${options.kind}`;
  actor.pos.setTo(options.x, options.y);
  actor.vel.setTo(options.vx, options.vy);
  actor.rotation = 0;
  actor.angularVelocity = 0;
  actor.scale.setTo(1, 1);
  actor.z = options.kind === "rocket" ? 21 : 20;
  actor.graphics.opacity = 1;
  actor.graphics.isVisible = true;
  actor.graphics.use(getProjectileGraphic(options.kind));

  const comp = actor.get(ProjectileComponent);
  comp.reconfigure({
    kind: options.kind,
    faction: options.faction,
    damage: options.damage,
    radius: options.radius,
    lifetimeSec: options.lifetimeSec,
    blastRadius: options.blastRadius,
  });
}
