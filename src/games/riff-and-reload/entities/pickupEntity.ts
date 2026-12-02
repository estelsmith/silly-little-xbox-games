import {
  Actor,
  Circle,
  Color,
  GraphicsGroup,
  Polygon,
  Rectangle,
  vec,
  type Graphic,
} from "excalibur";
import { PickupComponent } from "../components/pickupComponent.ts";
import type { PickupKind } from "../state/matchState.ts";

const pickupGraphicCache = new Map<PickupKind, Graphic>();

function getPickupGraphic(kind: PickupKind): Graphic {
  const cached = pickupGraphicCache.get(kind);
  if (cached) {
    return cached;
  }

  let graphic: Graphic;
  if (kind === "health") {
    const base = new Circle({
      radius: 12,
      color: Color.fromHex("#15803d"),
      strokeColor: Color.fromHex("#86efac"),
      lineWidth: 2,
    });
    const hBar = new Rectangle({ width: 12, height: 4, color: Color.White });
    const vBar = new Rectangle({ width: 4, height: 12, color: Color.White });

    graphic = new GraphicsGroup({
      members: [
        { graphic: base, offset: vec(0, 0) },
        { graphic: hBar, offset: vec(0, 0) },
        { graphic: vBar, offset: vec(0, 0) },
      ],
    });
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

    graphic = new GraphicsGroup({
      members: [
        { graphic: base, offset: vec(0, 0) },
        { graphic: core, offset: vec(0, 0) },
      ],
    });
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
    graphic = new GraphicsGroup({
      useAnchor: false,
      members: [
        { graphic: crate, offset: vec(-12, -12) },
        { graphic: bolt, offset: vec(-5, -7) },
      ],
    });
  }

  pickupGraphicCache.set(kind, graphic);
  return graphic;
}

export function createPickupEntity(kind: PickupKind, x: number, y: number): Actor {
  const pickup = new Actor({
    pos: vec(x, y),
    width: 24,
    height: 24,
    z: 10,
  });

  pickup.graphics.use(getPickupGraphic(kind));
  pickup.addComponent(new PickupComponent(kind));
  return pickup;
}
