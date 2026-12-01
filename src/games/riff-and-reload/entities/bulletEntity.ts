import { Actor, Circle, Color, Vector, vec } from "excalibur";
import {
  ProjectileComponent,
  type ProjectileFaction,
} from "../components/projectileComponent.ts";

export function createBulletEntity(options: {
  x: number;
  y: number;
  angle: number;
  speed: number;
  damage: number;
  faction: ProjectileFaction;
}): Actor {
  const isPlayer = options.faction === "player";
  const radius = isPlayer ? 5 : 6;

  const bullet = new Actor({
    pos: vec(options.x, options.y),
    width: radius * 2,
    height: radius * 2,
    vel: Vector.fromAngle(options.angle).scale(options.speed),
    z: 18,
  });

  bullet.graphics.use(
    new Circle({
      radius,
      color: isPlayer ? Color.fromHex("#fde047") : Color.fromHex("#fb7185"),
      strokeColor: isPlayer ? Color.fromHex("#fef9c3") : Color.fromHex("#fff1f2"),
      lineWidth: 2,
    }),
  );

  bullet.addComponent(new ProjectileComponent(options.faction, options.damage, radius));
  return bullet;
}
