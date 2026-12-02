import {
  Actor,
  BoundingBox,
  Circle,
  Color,
  Vector,
  vec,
  type ExcaliburGraphicsContext,
} from "excalibur";
import { GrenadeComponent } from "../components/grenadeComponent.ts";
import {
  GRENADE_DAMAGE,
  GRENADE_DRAG,
  GRENADE_FUSE_SEC,
  GRENADE_RADIUS,
  GRENADE_THROW_SPEED,
} from "../config.ts";

const BLAST_RING_SEGMENTS = 24;
const COLOR_GRENADE_FILL = Color.fromHex("#f59e0b");
const COLOR_GRENADE_STROKE = Color.fromHex("#fef08a");
const COLOR_CLUSTER_FILL = Color.fromHex("#fb923c");
const COLOR_WARNING_RING = Color.fromRGB(249, 115, 22, 0.55);

let cachedNormalGrenadeGraphic: Circle | null = null;
let cachedBombletGrenadeGraphic: Circle | null = null;

function getGrenadeGraphic(isBomblet: boolean): Circle {
  if (isBomblet) {
    cachedBombletGrenadeGraphic ??= new Circle({
      radius: 6,
      color: COLOR_CLUSTER_FILL,
      strokeColor: COLOR_GRENADE_STROKE,
      lineWidth: 2,
    });
    return cachedBombletGrenadeGraphic;
  }
  cachedNormalGrenadeGraphic ??= new Circle({
    radius: 9,
    color: COLOR_GRENADE_FILL,
    strokeColor: COLOR_GRENADE_STROKE,
    lineWidth: 2.5,
  });
  return cachedNormalGrenadeGraphic;
}

export function createGrenadeEntity(
  x: number,
  y: number,
  angle: number,
  options?: {
    readonly speed?: number;
    readonly fuseSec?: number;
    readonly explosionRadius?: number;
    readonly damage?: number;
    readonly isClusterBomblet?: boolean;
  },
): Actor {
  const isBomblet = options?.isClusterBomblet === true;
  const radius = isBomblet ? 6 : 9;
  const explosionRadius = options?.explosionRadius ?? GRENADE_RADIUS;

  const grenade = new Actor({
    pos: vec(x, y),
    width: radius * 2,
    height: radius * 2,
    vel: Vector.fromAngle(angle).scale(options?.speed ?? GRENADE_THROW_SPEED),
    z: 19,
  });

  grenade.graphics.use(getGrenadeGraphic(isBomblet));

  const comp = new GrenadeComponent(
    options?.fuseSec ?? GRENADE_FUSE_SEC,
    explosionRadius,
    options?.damage ?? GRENADE_DAMAGE,
    GRENADE_DRAG,
    isBomblet,
  );
  grenade.addComponent(comp);

  // Faint expanding blast-radius preview ring during the final 0.5s of fuse
  grenade.graphics.localBounds = BoundingBox.fromDimension(
    explosionRadius * 2 + 12,
    explosionRadius * 2 + 12,
    vec(0.5, 0.5),
  );
  grenade.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
    if (comp.remainingFuseSec > 0.5 || comp.remainingFuseSec <= 0) {
      return;
    }
    const t = 1 - comp.remainingFuseSec / 0.5;
    const ringR = explosionRadius * (0.45 + t * 0.55);
    for (let i = 0; i < BLAST_RING_SEGMENTS; i += 1) {
      if (i % 2 === 1) continue;
      const a0 = (i / BLAST_RING_SEGMENTS) * Math.PI * 2;
      const a1 = ((i + 1) / BLAST_RING_SEGMENTS) * Math.PI * 2;
      ctx.drawLine(
        vec(Math.cos(a0) * ringR, Math.sin(a0) * ringR),
        vec(Math.cos(a1) * ringR, Math.sin(a1) * ringR),
        COLOR_WARNING_RING,
        2,
      );
    }
  };

  return grenade;
}
