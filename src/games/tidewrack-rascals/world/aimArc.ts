import { type Actor, BoundingBox, type ExcaliburGraphicsContext } from "excalibur";
import { VecPool } from "../../../shared/vecPool.ts";
import { GRAVITY, LAUNCH_SPEED } from "../config.ts";
import type { Point } from "../contracts.ts";
import { createDrawnActor, paint, setVisible, type SpriteHost } from "./entityPools.ts";

export const ARC_DOTS = 14;
/** Only the start of the path is shown; the rest is practice. */
const SHOWN = 0.6;
const DEG = Math.PI / 180;

/** Seconds until a shot fired from `y` comes down to `floorY`. */
export function secondsToFall(y: number, aimDeg: number, floorY: number): number {
  const up = LAUNCH_SPEED * Math.sin(aimDeg * DEG);
  return (up + Math.sqrt(up * up + 2 * GRAVITY * Math.max(0, floorY - y))) / GRAVITY;
}

/** Dotted guide in front of the gun the captain is holding. */
export class AimArc {
  readonly actor: Actor;
  private readonly dots = new VecPool(ARC_DOTS);
  private x = 0;
  private y = 0;
  private vx = 0;
  private vy = 0;
  private stepSec = 0;
  private ready = true;

  constructor(host: SpriteHost, z: number) {
    this.actor = createDrawnActor(
      host,
      "aim-arc",
      z,
      new BoundingBox(0, -400, 1280, 720),
      (ctx) => {
        this.draw(ctx);
      },
    );
    setVisible(this.actor, false);
  }

  get active(): number {
    return this.actor.graphics.isVisible ? ARC_DOTS : 0;
  }

  /** `ready` is false while the gun reloads: the dots fade but keep showing the aim. */
  show(muzzle: Readonly<Point>, aimDeg: number, floorY: number, ready: boolean): void {
    this.x = muzzle.x;
    this.y = muzzle.y;
    this.vx = LAUNCH_SPEED * Math.cos(aimDeg * DEG);
    this.vy = -LAUNCH_SPEED * Math.sin(aimDeg * DEG);
    this.stepSec = (secondsToFall(muzzle.y, aimDeg, floorY) * SHOWN) / ARC_DOTS;
    this.ready = ready;
    setVisible(this.actor, true);
  }

  hide(): void {
    setVisible(this.actor, false);
  }

  private draw(ctx: ExcaliburGraphicsContext): void {
    this.dots.reset();
    ctx.save();
    ctx.opacity *= this.ready ? 1 : 0.45;
    for (let i = 1; i <= ARC_DOTS; i += 1) {
      const t = this.stepSec * i;
      const radius = 6.5 - 3.5 * (i / ARC_DOTS);
      ctx.drawCircle(
        this.dots.next(this.x + this.vx * t, this.y + this.vy * t + (GRAVITY * t * t) / 2),
        radius,
        paint("cream"),
        paint("ink"),
        2,
      );
    }
    ctx.restore();
  }
}
