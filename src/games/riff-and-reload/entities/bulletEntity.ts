import { Actor, Circle, Color, GraphicsGroup, Rectangle, Vector, vec } from "excalibur";
import {
  ProjectileComponent,
  type ProjectileFaction,
  type ProjectileOptions,
} from "../components/projectileComponent.ts";

const COLOR_PLAYER_DEFAULT = Color.fromHex("#fde047");
const COLOR_PLAYER_STROKE = Color.fromHex("#fef9c3");
const COLOR_PLAYER_AMPED = Color.fromHex("#fb7185");
const COLOR_PLAYER_AMPED_STROKE = Color.fromHex("#fde047");
const COLOR_PLAYER_BEAT = Color.fromHex("#67e8f9");
const COLOR_RAILGUN = Color.fromHex("#f43f5e");
const COLOR_RAILGUN_CORE = Color.fromHex("#ffffff");
const COLOR_ENEMY_FILL = Color.fromHex("#fb7185");
const COLOR_ENEMY_STROKE = Color.fromHex("#fff1f2");

export function createBulletEntity(options: {
  x: number;
  y: number;
  angle: number;
  speed: number;
  damage: number;
  faction: ProjectileFaction;
  isRailgun?: boolean;
  pierce?: number;
  ricochets?: number;
  knockback?: number;
  amped?: boolean;
  onBeat?: boolean;
  bypassShield?: boolean;
  lifetimeSec?: number;
}): Actor {
  const isPlayer = options.faction === "player";
  const isRailgun = options.isRailgun === true;
  const radius = isRailgun ? 7 : isPlayer ? (options.amped ? 6 : 5) : 6;

  const bullet = new Actor({
    pos: vec(options.x, options.y),
    width: radius * 2,
    height: radius * 2,
    vel: Vector.fromAngle(options.angle).scale(options.speed),
    rotation: options.angle,
    z: 18,
  });

  if (isPlayer) {
    const length = isRailgun ? 34 : options.amped ? 18 : 14;
    const thickness = isRailgun ? 7 : options.amped ? 5.5 : 4.5;
    const mainColor = isRailgun
      ? COLOR_RAILGUN
      : options.amped
        ? COLOR_PLAYER_AMPED
        : options.onBeat
          ? COLOR_PLAYER_BEAT
          : COLOR_PLAYER_DEFAULT;
    const strokeColor = isRailgun
      ? COLOR_RAILGUN_CORE
      : options.amped
        ? COLOR_PLAYER_AMPED_STROKE
        : COLOR_PLAYER_STROKE;

    const tracer = new Rectangle({
      width: length,
      height: thickness,
      color: mainColor,
      strokeColor,
      lineWidth: 1.5,
    });
    const tip = new Circle({
      radius: thickness * 0.55,
      color: COLOR_RAILGUN_CORE,
    });

    bullet.graphics.use(
      new GraphicsGroup({
        useAnchor: false,
        members: [
          { graphic: tracer, offset: vec(-length * 0.72, -thickness / 2) },
          { graphic: tip, offset: vec(length * 0.12 - tip.width / 2, -tip.height / 2) },
        ],
      }),
    );
  } else {
    bullet.graphics.use(
      new Circle({
        radius,
        color: COLOR_ENEMY_FILL,
        strokeColor: COLOR_ENEMY_STROKE,
        lineWidth: 2,
      }),
    );
  }

  const projOptions: ProjectileOptions = {
    pierce: options.pierce,
    ricochets: options.ricochets,
    knockback: options.knockback,
    amped: options.amped,
    onBeat: options.onBeat,
    bypassShield: options.bypassShield,
    lifetimeSec: options.lifetimeSec,
  };
  bullet.addComponent(
    new ProjectileComponent(
      options.faction,
      options.damage,
      radius,
      options.lifetimeSec ?? 2.5,
      projOptions,
    ),
  );
  return bullet;
}
