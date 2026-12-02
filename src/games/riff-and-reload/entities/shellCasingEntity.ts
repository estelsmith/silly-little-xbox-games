import { Actor, Color, Rectangle, Vector, vec } from "excalibur";
import { ShellCasingComponent } from "../components/shellCasingComponent.ts";

let sharedCasingGraphic: Rectangle | null = null;

function getCasingGraphic(): Rectangle {
  if (!sharedCasingGraphic) {
    sharedCasingGraphic = new Rectangle({
      width: 6,
      height: 3,
      color: Color.fromHex("#fbbf24"),
      strokeColor: Color.fromHex("#92400e"),
      lineWidth: 1,
    });
  }
  return sharedCasingGraphic;
}

export function createShellCasingEntity(x: number, y: number, aimAngle: number): Actor {
  // Eject roughly perpendicular to the right of the gun barrel with slight randomness
  const ejectAngle = aimAngle + Math.PI / 2 + (Math.random() - 0.5) * 0.7;
  const ejectSpeed = 95 + Math.random() * 85;

  const casing = new Actor({
    pos: vec(x, y),
    width: 6,
    height: 3,
    vel: Vector.fromAngle(ejectAngle).scale(ejectSpeed),
    angularVelocity: (Math.random() - 0.5) * 18,
    z: 5,
  });

  casing.graphics.use(getCasingGraphic());

  casing.addComponent(new ShellCasingComponent());
  return casing;
}
