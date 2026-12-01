import { Actor, Circle, Color, Vector, vec } from "excalibur";
import { GrenadeComponent } from "../components/grenadeComponent.ts";
import { GRENADE_THROW_SPEED } from "../config.ts";

export function createGrenadeEntity(x: number, y: number, angle: number): Actor {
  const grenade = new Actor({
    pos: vec(x, y),
    width: 18,
    height: 18,
    vel: Vector.fromAngle(angle).scale(GRENADE_THROW_SPEED),
    z: 19,
  });

  grenade.graphics.use(
    new Circle({
      radius: 9,
      color: Color.fromHex("#f59e0b"),
      strokeColor: Color.fromHex("#fef08a"),
      lineWidth: 2.5,
    }),
  );

  grenade.addComponent(new GrenadeComponent());
  return grenade;
}
