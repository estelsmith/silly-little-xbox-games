import {
  Actor,
  Circle,
  Color,
  GraphicsGroup,
  Rectangle,
  Vector,
  vec,
  type Graphic,
} from "excalibur";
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

type BulletVisualKind =
  "player_default" | "player_amped" | "player_beat" | "player_railgun" | "enemy";

const bulletGraphicCache = new Map<BulletVisualKind, Graphic>();

function getBulletGraphic(kind: BulletVisualKind): Graphic {
  const existing = bulletGraphicCache.get(kind);
  if (existing) {
    return existing;
  }

  let graphic: Graphic;
  if (kind === "enemy") {
    graphic = new Circle({
      radius: 6,
      color: COLOR_ENEMY_FILL,
      strokeColor: COLOR_ENEMY_STROKE,
      lineWidth: 2,
    });
  } else {
    const isRailgun = kind === "player_railgun";
    const isAmped = kind === "player_amped";
    const isBeat = kind === "player_beat";
    const length = isRailgun ? 34 : isAmped ? 18 : 14;
    const thickness = isRailgun ? 7 : isAmped ? 5.5 : 4.5;
    const mainColor = isRailgun
      ? COLOR_RAILGUN
      : isAmped
        ? COLOR_PLAYER_AMPED
        : isBeat
          ? COLOR_PLAYER_BEAT
          : COLOR_PLAYER_DEFAULT;
    const strokeColor = isRailgun
      ? COLOR_RAILGUN_CORE
      : isAmped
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

    graphic = new GraphicsGroup({
      useAnchor: false,
      members: [
        { graphic: tracer, offset: vec(-length * 0.72, -thickness / 2) },
        { graphic: tip, offset: vec(length * 0.12 - tip.width / 2, -tip.height / 2) },
      ],
    });
  }

  bulletGraphicCache.set(kind, graphic);
  return graphic;
}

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

  const visualKind: BulletVisualKind = !isPlayer
    ? "enemy"
    : isRailgun
      ? "player_railgun"
      : options.amped
        ? "player_amped"
        : options.onBeat
          ? "player_beat"
          : "player_default";
  bullet.graphics.use(getBulletGraphic(visualKind));

  const projOptions: ProjectileOptions = {
    isRailgun,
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
