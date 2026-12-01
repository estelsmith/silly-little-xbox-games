import { Actor, Circle, Color, GraphicsGroup, Rectangle, vec } from "excalibur";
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
  } else {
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
  }

  pickup.addComponent(new PickupComponent(kind));
  return pickup;
}
