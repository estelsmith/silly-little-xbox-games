import {
  Actor,
  BoundingBox,
  Circle,
  CollisionType,
  Color,
  Vector,
  vec,
  type ExcaliburGraphicsContext,
} from "excalibur";
import { GrenadeComponent } from "../components/grenadeComponent.ts";
import type { PlayerSlot } from "../components/playerComponent.ts";
import {
  GRENADE_DAMAGE,
  GRENADE_DRAG,
  GRENADE_FUSE_SEC,
  GRENADE_RADIUS,
  GRENADE_THROW_SPEED,
} from "../config.ts";

const BLAST_RING_SEGMENTS = 24;
const BLAST_RING_COS: readonly number[] = Array.from({ length: BLAST_RING_SEGMENTS }, (_, i) =>
  Math.cos((i / BLAST_RING_SEGMENTS) * Math.PI * 2),
);
const BLAST_RING_SIN: readonly number[] = Array.from({ length: BLAST_RING_SEGMENTS }, (_, i) =>
  Math.sin((i / BLAST_RING_SEGMENTS) * Math.PI * 2),
);

const COLOR_GRENADE_FILL = Color.fromHex("#f59e0b");
const COLOR_GRENADE_STROKE = Color.fromHex("#fef08a");
const COLOR_CLUSTER_FILL = Color.fromHex("#fb923c");
const COLOR_WARNING_RING = Color.fromRGB(249, 115, 22, 0.55);

let cachedNormalGrenadeGraphic: Circle | null = null;
let cachedBombletGrenadeGraphic: Circle | null = null;

export function clearGrenadeGraphicCache(): void {
  cachedNormalGrenadeGraphic = null;
  cachedBombletGrenadeGraphic = null;
}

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

export interface GrenadeSpawnOptions {
  readonly speed?: number;
  readonly fuseSec?: number;
  readonly explosionRadius?: number;
  readonly damage?: number;
  readonly isClusterBomblet?: boolean;
  readonly ownerSlot?: PlayerSlot;
}

export function configureGrenadeEntity(
  grenade: Actor,
  x: number,
  y: number,
  angle: number,
  options?: GrenadeSpawnOptions,
): void {
  const isBomblet = options?.isClusterBomblet === true;
  const explosionRadius = options?.explosionRadius ?? GRENADE_RADIUS;
  const speed = options?.speed ?? GRENADE_THROW_SPEED;

  grenade.pos.setTo(x, y);
  grenade.vel.setTo(Math.cos(angle) * speed, Math.sin(angle) * speed);
  grenade.rotation = 0;
  grenade.angularVelocity = 0;
  grenade.scale.setTo(1, 1);
  grenade.graphics.opacity = 1;
  grenade.graphics.isVisible = true;
  const nextGraphic = getGrenadeGraphic(isBomblet);
  if (grenade.graphics.current !== nextGraphic) {
    grenade.graphics.use(nextGraphic);
  }

  const comp = grenade.get(GrenadeComponent);
  if (comp.explosionRadius !== explosionRadius) {
    grenade.graphics.localBounds = BoundingBox.fromDimension(
      explosionRadius * 2 + 12,
      explosionRadius * 2 + 12,
      vec(0.5, 0.5),
    );
  }
  comp.reset(
    options?.fuseSec ?? GRENADE_FUSE_SEC,
    explosionRadius,
    options?.damage ?? GRENADE_DAMAGE,
    GRENADE_DRAG,
    isBomblet,
    options?.ownerSlot ?? 0,
  );
}

export function createGrenadeEntity(
  x: number,
  y: number,
  angle: number,
  options?: GrenadeSpawnOptions,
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
    collisionType: CollisionType.PreventCollision,
  });

  grenade.graphics.use(getGrenadeGraphic(isBomblet));

  const comp = new GrenadeComponent(
    options?.fuseSec ?? GRENADE_FUSE_SEC,
    explosionRadius,
    options?.damage ?? GRENADE_DAMAGE,
    GRENADE_DRAG,
    isBomblet,
    options?.ownerSlot ?? 0,
  );
  grenade.addComponent(comp);

  // Faint expanding blast-radius preview ring during the final 0.5s of fuse.
  // Each grenade owns distinct vertex Vectors so Excalibur's deferred WebGL queue
  // and concurrent cluster grenades never overwrite each other's endpoints.
  const ringPoints: readonly Vector[] = Array.from({ length: BLAST_RING_SEGMENTS }, () =>
    vec(0, 0),
  );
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
    const ringR = comp.explosionRadius * (0.45 + t * 0.55);
    for (let i = 0; i < BLAST_RING_SEGMENTS; i += 2) {
      const p0 = ringPoints[i];
      const p1 = ringPoints[i + 1];
      if (!p0 || !p1) {
        continue;
      }
      const c0 = BLAST_RING_COS[i] ?? 1;
      const s0 = BLAST_RING_SIN[i] ?? 0;
      const c1 = BLAST_RING_COS[i + 1] ?? 1;
      const s1 = BLAST_RING_SIN[i + 1] ?? 0;
      p0.setTo(c0 * ringR, s0 * ringR);
      p1.setTo(c1 * ringR, s1 * ringR);
      ctx.drawLine(p0, p1, COLOR_WARNING_RING, 2);
    }
  };

  return grenade;
}
