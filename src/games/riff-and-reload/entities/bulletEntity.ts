import { Actor, CollisionType, vec, type Graphic } from "excalibur";
import { createCrispCanvas } from "../../../shared/ui.ts";
import type { PlayerSlot } from "../components/playerComponent.ts";
import { ProjectileComponent, type ProjectileFaction } from "../components/projectileComponent.ts";

type BulletVisualKind =
  | "player_default"
  | "player2_default"
  | "player_amped"
  | "player_beat"
  | "player_railgun"
  | "enemy";

const bulletGraphicCache = new Map<BulletVisualKind, Graphic>();

export function clearBulletGraphicCache(): void {
  bulletGraphicCache.clear();
}

function getBulletGraphic(kind: BulletVisualKind): Graphic {
  const existing = bulletGraphicCache.get(kind);
  if (existing) {
    return existing;
  }

  let graphic: Graphic;
  if (kind === "enemy") {
    graphic = createCrispCanvas({
      width: 16,
      height: 16,
      cache: true,
      draw: (ctx: CanvasRenderingContext2D) => {
        ctx.beginPath();
        ctx.arc(8, 8, 6, 0, Math.PI * 2);
        ctx.fillStyle = "#fb7185";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#fff1f2";
        ctx.stroke();
      },
    });
  } else {
    const isRailgun = kind === "player_railgun";
    const isAmped = kind === "player_amped";
    const isBeat = kind === "player_beat";
    const isP2 = kind === "player2_default";
    const length = isRailgun ? 34 : isAmped ? 18 : 14;
    const thickness = isRailgun ? 7 : isAmped ? 5.5 : 4.5;
    const mainColor = isRailgun
      ? "#f43f5e"
      : isAmped
        ? "#fb7185"
        : isBeat
          ? "#67e8f9"
          : isP2
            ? "#38bdf8"
            : "#fde047";
    const strokeColor = isRailgun ? "#ffffff" : isAmped ? "#fde047" : isP2 ? "#e0f2fe" : "#fef9c3";
    const halfW = Math.ceil(length * 0.75 + 4);
    const canvasW = halfW * 2;
    const canvasH = Math.ceil(thickness + 8);
    const cy = canvasH / 2;

    graphic = createCrispCanvas({
      width: canvasW,
      height: canvasH,
      cache: true,
      draw: (ctx: CanvasRenderingContext2D) => {
        ctx.fillStyle = mainColor;
        ctx.fillRect(halfW - length * 0.72, cy - thickness / 2, length, thickness);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = strokeColor;
        ctx.strokeRect(halfW - length * 0.72, cy - thickness / 2, length, thickness);

        ctx.beginPath();
        ctx.arc(halfW + length * 0.12, cy, thickness * 0.55, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
      },
    });
  }

  bulletGraphicCache.set(kind, graphic);
  return graphic;
}

export interface BulletSpawnOptions {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly speed: number;
  readonly damage: number;
  readonly faction: ProjectileFaction;
  readonly ownerSlot?: PlayerSlot;
  readonly isRailgun?: boolean;
  readonly pierce?: number;
  readonly ricochets?: number;
  readonly knockback?: number;
  readonly amped?: boolean;
  readonly onBeat?: boolean;
  readonly bypassShield?: boolean;
  readonly lifetimeSec?: number;
}

export function configureBulletEntity(bullet: Actor, options: BulletSpawnOptions): void {
  const isPlayer = options.faction === "player";
  const isRailgun = options.isRailgun === true;
  const radius = isRailgun ? 7 : isPlayer ? (options.amped ? 6 : 5) : 6;

  bullet.pos.setTo(options.x, options.y);
  bullet.vel.setTo(
    Math.cos(options.angle) * options.speed,
    Math.sin(options.angle) * options.speed,
  );
  bullet.rotation = options.angle;
  bullet.scale.setTo(1, 1);
  bullet.graphics.opacity = 1;
  bullet.graphics.isVisible = true;

  const visualKind: BulletVisualKind = !isPlayer
    ? "enemy"
    : isRailgun
      ? "player_railgun"
      : options.amped
        ? "player_amped"
        : options.onBeat
          ? "player_beat"
          : options.ownerSlot === 1
            ? "player2_default"
            : "player_default";
  const nextGraphic = getBulletGraphic(visualKind);
  if (bullet.graphics.current !== nextGraphic) {
    bullet.graphics.use(nextGraphic);
  }

  bullet
    .get(ProjectileComponent)
    .reset(options.faction, options.damage, radius, options.lifetimeSec ?? 2.5, options);
}

export function createBulletEntity(options: BulletSpawnOptions): Actor {
  const isPlayer = options.faction === "player";
  const isRailgun = options.isRailgun === true;
  const radius = isRailgun ? 7 : isPlayer ? (options.amped ? 6 : 5) : 6;

  const bullet = new Actor({
    pos: vec(options.x, options.y),
    z: 18,
    collisionType: CollisionType.PreventCollision,
  });

  bullet.addComponent(
    new ProjectileComponent(options.faction, options.damage, radius, options.lifetimeSec ?? 2.5),
  );
  configureBulletEntity(bullet, options);
  return bullet;
}
