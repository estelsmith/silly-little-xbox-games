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
import type { InputBinding } from "../../../shared/input.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { PlayerComponent, type PlayerSlot } from "../components/playerComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import {
  ALL_WEAPON_IDS,
  ARENA_HEIGHT,
  ARENA_WIDTH,
  PLAYER_MAX_HP,
  PLAYER_PALETTES,
  PLAYER_RADIUS,
  type WeaponId,
} from "../config.ts";

const COLOR_DARK = Color.fromHex("#0f172a");
const COLOR_STEEL = Color.fromHex("#cbd5e1");
const COLOR_GUNMETAL = Color.fromHex("#475569");
const COLOR_WOOD = Color.fromHex("#b45309");
const COLOR_PISTOL_ACCENT = Color.fromHex("#fde047");
const COLOR_SHOTGUN_ACCENT = Color.fromHex("#fb923c");
const COLOR_SMG_ACCENT = Color.fromHex("#38bdf8");
const COLOR_RIFLE_ACCENT = Color.fromHex("#4ade80");
const COLOR_RAIL_CORE = Color.fromHex("#f43f5e");
const COLOR_RAIL_GLOW = Color.fromHex("#fecdd3");
const COLOR_DOWNED_FILL = Color.fromHex("#450a0a");
const COLOR_DOWNED_STROKE = Color.fromHex("#f87171");
const COLOR_DOWNED_CROSS = Color.fromHex("#fde047");

const playerWeaponGraphicCache = new Map<string, Graphic>();
const playerDownedGraphicCache = new Map<PlayerSlot, Graphic>();

export function clearPlayerGraphicCache(): void {
  playerWeaponGraphicCache.clear();
  playerDownedGraphicCache.clear();
}

function buildPlayerWeaponGraphic(slot: PlayerSlot, weaponId: WeaponId): Graphic {
  const key = `${String(slot)}:${weaponId}`;
  const cached = playerWeaponGraphicCache.get(key);
  if (cached) {
    return cached;
  }

  const palette = PLAYER_PALETTES[slot];
  const body = new Circle({
    radius: PLAYER_RADIUS,
    color: Color.fromHex(palette.fillHex),
    strokeColor: Color.fromHex(palette.strokeHex),
    lineWidth: 3,
  });

  const members: { graphic: Graphic; offset: ReturnType<typeof vec> }[] = [
    { graphic: body, offset: vec(-body.width / 2, -body.height / 2) },
  ];

  if (weaponId === "pistol") {
    const slide = new Rectangle({
      width: 13,
      height: 6,
      color: COLOR_STEEL,
      strokeColor: COLOR_DARK,
      lineWidth: 1.4,
    });
    const tip = new Rectangle({
      width: 3,
      height: 4,
      color: COLOR_PISTOL_ACCENT,
    });
    members.push(
      { graphic: slide, offset: vec(PLAYER_RADIUS - 3, -3) },
      { graphic: tip, offset: vec(PLAYER_RADIUS + 8, -2) },
    );
  } else if (weaponId === "shotgun") {
    const stock = new Rectangle({
      width: 8,
      height: 8,
      color: COLOR_WOOD,
      strokeColor: COLOR_DARK,
      lineWidth: 1.2,
    });
    const topBarrel = new Rectangle({
      width: 15,
      height: 4.5,
      color: COLOR_STEEL,
      strokeColor: COLOR_DARK,
      lineWidth: 1.2,
    });
    const botBarrel = new Rectangle({
      width: 15,
      height: 4.5,
      color: COLOR_STEEL,
      strokeColor: COLOR_DARK,
      lineWidth: 1.2,
    });
    const band = new Rectangle({
      width: 3.5,
      height: 11,
      color: COLOR_SHOTGUN_ACCENT,
    });
    members.push(
      { graphic: stock, offset: vec(PLAYER_RADIUS - 6, -4) },
      { graphic: topBarrel, offset: vec(PLAYER_RADIUS - 1, -5.5) },
      { graphic: botBarrel, offset: vec(PLAYER_RADIUS - 1, 1) },
      { graphic: band, offset: vec(PLAYER_RADIUS + 9, -5.5) },
    );
  } else if (weaponId === "smg") {
    const receiver = new Rectangle({
      width: 14,
      height: 7,
      color: COLOR_GUNMETAL,
      strokeColor: COLOR_DARK,
      lineWidth: 1.4,
    });
    const mag = new Rectangle({
      width: 5,
      height: 10,
      color: COLOR_SMG_ACCENT,
      strokeColor: COLOR_DARK,
      lineWidth: 1.2,
    });
    const barrel = new Rectangle({
      width: 7,
      height: 4,
      color: COLOR_STEEL,
    });
    members.push(
      { graphic: mag, offset: vec(PLAYER_RADIUS + 1, 1) },
      { graphic: receiver, offset: vec(PLAYER_RADIUS - 3, -3.5) },
      { graphic: barrel, offset: vec(PLAYER_RADIUS + 10, -2) },
    );
  } else if (weaponId === "assault_rifle") {
    const handguard = new Rectangle({
      width: 16,
      height: 6.5,
      color: COLOR_GUNMETAL,
      strokeColor: COLOR_DARK,
      lineWidth: 1.4,
    });
    const stripe = new Rectangle({
      width: 9,
      height: 2.5,
      color: COLOR_RIFLE_ACCENT,
    });
    const barrel = new Rectangle({
      width: 10,
      height: 3.5,
      color: COLOR_STEEL,
      strokeColor: COLOR_DARK,
      lineWidth: 1.1,
    });
    members.push(
      { graphic: barrel, offset: vec(PLAYER_RADIUS + 10, -1.75) },
      { graphic: handguard, offset: vec(PLAYER_RADIUS - 4, -3.25) },
      { graphic: stripe, offset: vec(PLAYER_RADIUS, -1.25) },
    );
  } else {
    // Railgun: twin dark electromagnetic rails sandwiching a glowing rose energy core
    const bodyMount = new Rectangle({
      width: 10,
      height: 11,
      color: COLOR_GUNMETAL,
      strokeColor: COLOR_DARK,
      lineWidth: 1.4,
    });
    const topRail = new Rectangle({
      width: 22,
      height: 3.5,
      color: COLOR_STEEL,
      strokeColor: COLOR_DARK,
      lineWidth: 1.1,
    });
    const botRail = new Rectangle({
      width: 22,
      height: 3.5,
      color: COLOR_STEEL,
      strokeColor: COLOR_DARK,
      lineWidth: 1.1,
    });
    const core = new Rectangle({
      width: 20,
      height: 3.2,
      color: COLOR_RAIL_CORE,
    });
    const tip = new Polygon({
      points: [vec(0, -3), vec(5, 0), vec(0, 3)],
      color: COLOR_RAIL_GLOW,
    });
    members.push(
      { graphic: bodyMount, offset: vec(PLAYER_RADIUS - 5, -5.5) },
      { graphic: core, offset: vec(PLAYER_RADIUS + 1, -1.6) },
      { graphic: topRail, offset: vec(PLAYER_RADIUS + 1, -5.5) },
      { graphic: botRail, offset: vec(PLAYER_RADIUS + 1, 2) },
      { graphic: tip, offset: vec(PLAYER_RADIUS + 22, -3) },
    );
  }

  const group = new GraphicsGroup({
    useAnchor: false,
    members,
  });
  playerWeaponGraphicCache.set(key, group);
  return group;
}

function buildDownedGraphic(slot: PlayerSlot): Graphic {
  const cached = playerDownedGraphicCache.get(slot);
  if (cached) {
    return cached;
  }
  const palette = PLAYER_PALETTES[slot];
  const body = new Circle({
    radius: PLAYER_RADIUS,
    color: COLOR_DOWNED_FILL,
    strokeColor: COLOR_DOWNED_STROKE,
    lineWidth: 3,
  });
  const innerRing = new Circle({
    radius: PLAYER_RADIUS - 5,
    color: Color.Transparent,
    strokeColor: Color.fromHex(palette.accentHex),
    lineWidth: 2,
  });
  const hBar = new Rectangle({ width: 12, height: 3.5, color: COLOR_DOWNED_CROSS });
  const vBar = new Rectangle({ width: 3.5, height: 12, color: COLOR_DOWNED_CROSS });
  const group = new GraphicsGroup({
    useAnchor: false,
    members: [
      { graphic: body, offset: vec(-body.width / 2, -body.height / 2) },
      { graphic: innerRing, offset: vec(-innerRing.width / 2, -innerRing.height / 2) },
      { graphic: hBar, offset: vec(-hBar.width / 2, -hBar.height / 2) },
      { graphic: vBar, offset: vec(-vBar.width / 2, -vBar.height / 2) },
    ],
  });
  playerDownedGraphicCache.set(slot, group);
  return group;
}

export interface CreatePlayerOptions {
  readonly slot?: PlayerSlot;
  readonly binding?: InputBinding;
  readonly x?: number;
  readonly y?: number;
}

export function createPlayerEntity(options: CreatePlayerOptions = {}): Actor {
  const slot = options.slot ?? 0;
  const binding: InputBinding = options.binding ?? { kind: "keyboard-mouse" };
  const player = new Actor({
    name: slot === 0 ? "player" : "player-2",
    pos: vec(options.x ?? ARENA_WIDTH / 2, options.y ?? ARENA_HEIGHT / 2),
    z: 20,
    collisionType: CollisionType.PreventCollision,
  });

  for (const weaponId of ALL_WEAPON_IDS) {
    player.graphics.add(weaponId, buildPlayerWeaponGraphic(slot, weaponId));
  }
  player.graphics.add("downed", buildDownedGraphic(slot));
  player.graphics.use("pistol");

  player.addComponent(new PlayerComponent(slot, binding));
  player.addComponent(new HealthComponent(PLAYER_MAX_HP));
  player.addComponent(new WeaponComponent());

  return player;
}
