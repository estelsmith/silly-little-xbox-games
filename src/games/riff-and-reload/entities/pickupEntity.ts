import {
  Actor,
  Circle,
  CollisionType,
  Color,
  GraphicsGroup,
  Polygon,
  Rectangle,
  vec,
  type Graphic,
} from "excalibur";
import { createCrispCanvas } from "../../../shared/ui.ts";
import { PickupComponent } from "../components/pickupComponent.ts";
import type { PickupKind } from "../state/matchState.ts";

const pickupGraphicCache = new Map<PickupKind, Graphic>();

export function clearPickupGraphicCache(): void {
  pickupGraphicCache.clear();
}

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
      useAnchor: false,
      members: [
        { graphic: base, offset: vec(-base.width / 2, -base.height / 2) },
        { graphic: hBar, offset: vec(-hBar.width / 2, -hBar.height / 2) },
        { graphic: vBar, offset: vec(-vBar.width / 2, -vBar.height / 2) },
      ],
    });
  } else if (kind === "grenade") {
    graphic = createCrispCanvas({
      width: 28,
      height: 28,
      cache: true,
      draw: (ctx: CanvasRenderingContext2D) => {
        const cx = 14;
        const cy = 14;

        // Matching circular amber/gold pickup badge
        ctx.beginPath();
        ctx.arc(cx, cy, 12, 0, Math.PI * 2);
        ctx.fillStyle = "#78350f";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#fde047";
        ctx.stroke();

        // Safety lever ("spoon") curving over the right shoulder
        ctx.strokeStyle = "#e2e8f0";
        ctx.lineWidth = 1.8;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(15.2, 8.6);
        ctx.quadraticCurveTo(19.6, 8.8, 19.6, 14.8);
        ctx.stroke();

        // Segmented frag grenade body
        ctx.beginPath();
        ctx.ellipse(13.4, 16.6, 5.1, 6.0, 0, 0, Math.PI * 2);
        ctx.fillStyle = "#fbbf24";
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = "#451a03";
        ctx.stroke();

        // Pineapple segmentation grooves across grenade body
        ctx.strokeStyle = "#92400e";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(8.8, 15.2);
        ctx.lineTo(18.0, 15.2);
        ctx.moveTo(9.1, 18.2);
        ctx.lineTo(17.7, 18.2);
        ctx.moveTo(13.4, 11.2);
        ctx.lineTo(13.4, 22.0);
        ctx.stroke();

        // Metallic fuse collar / neck
        ctx.fillStyle = "#e2e8f0";
        ctx.fillRect(11.1, 8.2, 4.6, 2.7);
        ctx.fillStyle = "#94a3b8";
        ctx.fillRect(11.1, 10.1, 4.6, 0.9);

        // Circular pull-pin ring on the top-left
        ctx.beginPath();
        ctx.arc(9.1, 8.8, 2.1, 0, Math.PI * 2);
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      },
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

export function configurePickupEntity(pickup: Actor, kind: PickupKind, x: number, y: number): void {
  pickup.pos.setTo(x, y);
  pickup.vel.setTo(0, 0);
  pickup.scale.setTo(1, 1);
  pickup.graphics.opacity = 1;
  pickup.graphics.use(getPickupGraphic(kind));
  pickup.graphics.isVisible = true;
  pickup.get(PickupComponent).reset(kind);
}

export function createPickupEntity(kind: PickupKind, x: number, y: number): Actor {
  const pickup = new Actor({
    pos: vec(x, y),
    z: 10,
    collisionType: CollisionType.PreventCollision,
  });

  pickup.addComponent(new PickupComponent(kind));
  configurePickupEntity(pickup, kind, x, y);
  return pickup;
}
