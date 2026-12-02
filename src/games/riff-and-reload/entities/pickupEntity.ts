import { Actor, Circle, Color, GraphicsGroup, Polygon, Rectangle, vec } from "excalibur";
import { PickupComponent } from "../components/pickupComponent.ts";
import type { PickupKind } from "../state/matchState.ts";

export function createPickupEntity(kind: PickupKind, x: number, y: number): Actor {
  const pickup = new Actor({
    pos: vec(x, y),
    width: 24,
    height: 24,
    z: 10,
  });

  if (kind === "health") {
    const base = new Circle({
      radius: 12,
      color: Color.fromHex("#15803d"),
      strokeColor: Color.fromHex("#86efac"),
      lineWidth: 2,
    });
    const hBar = new Rectangle({ width: 12, height: 4, color: Color.White });
    const vBar = new Rectangle({ width: 4, height: 12, color: Color.White });

    pickup.graphics.use(
      new GraphicsGroup({
        members: [
          { graphic: base, offset: vec(0, 0) },
          { graphic: hBar, offset: vec(0, 0) },
          { graphic: vBar, offset: vec(0, 0) },
        ],
      }),
    );
  } else if (kind === "grenade") {
    const base = new Circle({
      radius: 12,
      color: Color.fromHex("#b45309"),
      strokeColor: Color.fromHex("#fde047"),
      lineWidth: 2,
    });
    const core = new Circle({
      radius: 5,
      color: Color.fromHex("#fef08a"),
    });

    pickup.graphics.use(
      new GraphicsGroup({
        members: [
          { graphic: base, offset: vec(0, 0) },
          { graphic: core, offset: vec(0, 0) },
        ],
      }),
    );
  } else {
    // Weapon crate / Guitar Pick emblem
    const crate = new Rectangle({
      width: 24,
      height: 24,
      color: Color.fromHex("#6d28d9"),
      strokeColor: Color.fromHex("#67e8f9"),
      lineWidth: 2.5,
    });
    const bolt = new Polygon({
      points: [vec(4, 0), vec(0, 7), vec(5, 7), vec(2, 14), vec(10, 5), vec(5, 5)],
      color: Color.fromHex("#fde047"),
    });
    pickup.graphics.use(
      new GraphicsGroup({
        useAnchor: false,
        members: [
          { graphic: crate, offset: vec(-12, -12) },
          { graphic: bolt, offset: vec(-5, -7) },
        ],
      }),
    );
  }

  pickup.addComponent(new PickupComponent(kind));
  return pickup;
}
