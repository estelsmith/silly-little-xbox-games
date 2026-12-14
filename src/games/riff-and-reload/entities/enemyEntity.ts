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
import { EnemyComponent } from "../components/enemyComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { ENEMY_STATS, isBossArchetype, type EnemyArchetype } from "../config.ts";

const COLOR_WHITE = Color.fromHex("#ffffff");
const COLOR_DARK = Color.fromHex("#111827");
const COLOR_FLASH_STROKE = Color.fromHex("#fef08a");
const COLOR_HORN = Color.fromHex("#f8fafc");
const COLOR_SHIELD = Color.fromHex("#67e8f9");
const COLOR_SHIELD_GLOW = Color.fromHex("#ecfeff");
const COLOR_SHIELD_FLASH_HALO = Color.fromRGB(34, 211, 238, 0.45);
const COLOR_PYRO_RING = Color.fromHex("#713f12");
const COLOR_BOSS_GOLD = Color.fromHex("#facc15");
const COLOR_CHARGE_AURA = Color.fromRGB(239, 68, 68, 0.35);
const COLOR_ENRAGED_AURA = Color.fromRGB(239, 68, 68, 0.42);
const COLOR_ENRAGED_EYE = Color.fromHex("#ef4444");
const COLOR_ENRAGED_CORE = Color.fromHex("#fef08a");
const COLOR_MOLTEN = Color.fromHex("#dc2626");
const COLOR_MORTAR_STEEL = Color.fromHex("#334155");

function buildEnemyGraphic(
  archetype: EnemyArchetype,
  r: number,
  colorHex: string,
  enraged = false,
): Graphic {
  const fill = Color.fromHex(colorHex);

  if (archetype === "rusher") {
    // Aggressive spiky forward chevron
    const chevron = new Polygon({
      points: [
        vec(r * 1.35, 0),
        vec(-r * 0.95, -r * 0.95),
        vec(-r * 0.4, 0),
        vec(-r * 0.95, r * 0.95),
      ],
      color: fill,
      strokeColor: COLOR_WHITE,
      lineWidth: 2,
    });
    const core = new Circle({
      radius: r * 0.35,
      color: COLOR_FLASH_STROKE,
    });
    return new GraphicsGroup({
      useAnchor: false,
      members: [
        { graphic: chevron, offset: vec(-r * 0.95, -r * 0.95) },
        { graphic: core, offset: vec(-core.width / 2, -core.height / 2) },
      ],
    });
  }

  if (archetype === "shooter") {
    // Diamond body + single forward gun barrel
    const diamond = new Polygon({
      points: [vec(r, 0), vec(0, r), vec(-r, 0), vec(0, -r)],
      color: fill,
      strokeColor: COLOR_WHITE,
      lineWidth: 2.2,
    });
    const barrel = new Rectangle({
      width: r * 0.85,
      height: 7,
      color: COLOR_WHITE,
      strokeColor: COLOR_DARK,
      lineWidth: 1.5,
    });
    return new GraphicsGroup({
      useAnchor: false,
      members: [
        { graphic: diamond, offset: vec(-r, -r) },
        { graphic: barrel, offset: vec(r * 0.35, -3.5) },
      ],
    });
  }

  if (archetype === "spreader") {
    // Wide winged chassis + twin angled barrels
    const body = new Polygon({
      points: [
        vec(r * 0.95, -r * 0.45),
        vec(r * 0.95, r * 0.45),
        vec(-r * 0.6, r * 1.15),
        vec(-r * 1.0, 0),
        vec(-r * 0.6, -r * 1.15),
      ],
      color: fill,
      strokeColor: COLOR_WHITE,
      lineWidth: 2.2,
    });
    const topBarrel = new Rectangle({ width: 12, height: 5, color: COLOR_WHITE });
    const botBarrel = new Rectangle({ width: 12, height: 5, color: COLOR_WHITE });
    return new GraphicsGroup({
      useAnchor: false,
      members: [
        { graphic: body, offset: vec(-r, -r * 1.15) },
        { graphic: topBarrel, offset: vec(r * 0.55, -10) },
        { graphic: botBarrel, offset: vec(r * 0.55, 5) },
      ],
    });
  }

  if (archetype === "brute") {
    // Hulking armored octagon + twin forward horns
    const s = r * 0.42;
    const oct = new Polygon({
      points: [
        vec(r, -s),
        vec(r, s),
        vec(s, r),
        vec(-s, r),
        vec(-r, s),
        vec(-r, -s),
        vec(-s, -r),
        vec(s, -r),
      ],
      color: fill,
      strokeColor: COLOR_WHITE,
      lineWidth: 3,
    });
    const hornTop = new Polygon({
      points: [vec(0, 0), vec(13, -5), vec(3, 6)],
      color: COLOR_HORN,
      strokeColor: COLOR_DARK,
      lineWidth: 1.5,
    });
    const hornBot = new Polygon({
      points: [vec(0, 0), vec(13, 5), vec(3, -6)],
      color: COLOR_HORN,
      strokeColor: COLOR_DARK,
      lineWidth: 1.5,
    });
    return new GraphicsGroup({
      useAnchor: false,
      members: [
        { graphic: oct, offset: vec(-r, -r) },
        { graphic: hornTop, offset: vec(r - 4, -r * 0.72) },
        { graphic: hornBot, offset: vec(r - 4, r * 0.45) },
      ],
    });
  }

  if (archetype === "pyro") {
    // Hazard bomb core with glowing center
    const outer = new Circle({
      radius: r,
      color: fill,
      strokeColor: COLOR_PYRO_RING,
      lineWidth: 3.5,
    });
    const inner = new Circle({
      radius: r * 0.48,
      color: COLOR_MOLTEN,
      strokeColor: COLOR_FLASH_STROKE,
      lineWidth: 2,
    });
    const pointer = new Polygon({
      points: [vec(0, 0), vec(8, 4), vec(0, 8)],
      color: COLOR_FLASH_STROKE,
    });
    return new GraphicsGroup({
      useAnchor: false,
      members: [
        { graphic: outer, offset: vec(-outer.width / 2, -outer.height / 2) },
        { graphic: inner, offset: vec(-inner.width / 2, -inner.height / 2) },
        { graphic: pointer, offset: vec(r - 1, -4) },
      ],
    });
  }

  if (archetype === "shielded") {
    // Armored roadie with bright curved frontal amp-shield on +X
    const body = new Circle({
      radius: r * 0.88,
      color: fill,
      strokeColor: COLOR_WHITE,
      lineWidth: 2.2,
    });
    const shield = new Polygon({
      points: [
        vec(0, -r * 1.05),
        vec(9, -r * 0.65),
        vec(12, 0),
        vec(9, r * 0.65),
        vec(0, r * 1.05),
        vec(-3, r * 0.75),
        vec(3, 0),
        vec(-3, -r * 0.75),
      ],
      color: COLOR_SHIELD,
      strokeColor: COLOR_SHIELD_GLOW,
      lineWidth: 2,
    });
    return new GraphicsGroup({
      useAnchor: false,
      members: [
        { graphic: body, offset: vec(-body.width / 2, -body.height / 2) },
        { graphic: shield, offset: vec(r * 0.52, -r * 1.05) },
      ],
    });
  }

  if (archetype === "pyro_rig") {
    // Boss 2: "THE PYRO STAGE RIG" — industrial flame furnace with twin mortar tubes
    const s = r * 0.45;
    const hull = new Polygon({
      points: [
        vec(r, -s),
        vec(r, s),
        vec(s, r),
        vec(-s, r),
        vec(-r, s),
        vec(-r, -s),
        vec(-s, -r),
        vec(s, -r),
      ],
      color: enraged ? COLOR_MOLTEN : fill,
      strokeColor: enraged ? COLOR_ENRAGED_CORE : COLOR_BOSS_GOLD,
      lineWidth: 4,
    });
    const topMortar = new Rectangle({
      width: 24,
      height: 12,
      color: COLOR_MORTAR_STEEL,
      strokeColor: COLOR_BOSS_GOLD,
      lineWidth: 2,
    });
    const botMortar = new Rectangle({
      width: 24,
      height: 12,
      color: COLOR_MORTAR_STEEL,
      strokeColor: COLOR_BOSS_GOLD,
      lineWidth: 2,
    });
    const furnace = new Circle({
      radius: r * 0.44,
      color: enraged ? COLOR_ENRAGED_CORE : COLOR_MOLTEN,
      strokeColor: COLOR_BOSS_GOLD,
      lineWidth: 3,
    });
    const core = new Circle({
      radius: r * 0.22,
      color: enraged ? COLOR_WHITE : COLOR_ENRAGED_CORE,
    });
    const nozzle = new Polygon({
      points: [vec(0, -10), vec(16, -6), vec(16, 6), vec(0, 10)],
      color: COLOR_BOSS_GOLD,
      strokeColor: COLOR_DARK,
      lineWidth: 2,
    });
    const members: { graphic: Graphic; offset: ReturnType<typeof vec> }[] = [];
    if (enraged) {
      const aura = new Circle({
        radius: r * 1.32,
        color: COLOR_ENRAGED_AURA,
        strokeColor: COLOR_ENRAGED_EYE,
        lineWidth: 2.5,
      });
      members.push({ graphic: aura, offset: vec(-aura.width / 2, -aura.height / 2) });
    }
    members.push(
      { graphic: hull, offset: vec(-r, -r) },
      { graphic: topMortar, offset: vec(-12, -r - 4) },
      { graphic: botMortar, offset: vec(-12, r - 8) },
      { graphic: nozzle, offset: vec(r - 4, -10) },
      { graphic: furnace, offset: vec(-furnace.width / 2, -furnace.height / 2) },
      { graphic: core, offset: vec(-core.width / 2, -core.height / 2) },
    );
    return new GraphicsGroup({
      useAnchor: false,
      members,
    });
  }

  // Boss 1: "THE AMP GOLEM" — massive horned speaker stack
  const chassis = new Rectangle({
    width: r * 1.85,
    height: r * 1.85,
    color: fill,
    strokeColor: enraged ? COLOR_ENRAGED_CORE : COLOR_BOSS_GOLD,
    lineWidth: 4,
  });
  const coneTop = new Circle({
    radius: r * 0.34,
    color: enraged ? COLOR_ENRAGED_EYE : COLOR_DARK,
    strokeColor: enraged ? COLOR_ENRAGED_CORE : COLOR_BOSS_GOLD,
    lineWidth: 2.5,
  });
  const coneBot = new Circle({
    radius: r * 0.34,
    color: enraged ? COLOR_ENRAGED_EYE : COLOR_DARK,
    strokeColor: enraged ? COLOR_ENRAGED_CORE : COLOR_BOSS_GOLD,
    lineWidth: 2.5,
  });
  const hornTop = new Polygon({
    points: [vec(0, 0), vec(20, -10), vec(4, 10)],
    color: COLOR_HORN,
    strokeColor: COLOR_DARK,
    lineWidth: 2,
  });
  const hornBot = new Polygon({
    points: [vec(0, 0), vec(20, 10), vec(4, -10)],
    color: COLOR_HORN,
    strokeColor: COLOR_DARK,
    lineWidth: 2,
  });

  const members: { graphic: Graphic; offset: ReturnType<typeof vec> }[] = [];
  if (enraged) {
    const aura = new Circle({
      radius: r * 1.32,
      color: COLOR_ENRAGED_AURA,
      strokeColor: COLOR_ENRAGED_EYE,
      lineWidth: 2.5,
    });
    members.push({ graphic: aura, offset: vec(-aura.width / 2, -aura.height / 2) });
  }
  members.push(
    { graphic: chassis, offset: vec(-chassis.width / 2, -chassis.height / 2) },
    { graphic: coneTop, offset: vec(-coneTop.width / 2 - 4, -coneTop.height - 2) },
    { graphic: coneBot, offset: vec(-coneBot.width / 2 - 4, 2) },
    { graphic: hornTop, offset: vec(r * 0.78, -r * 0.75) },
    { graphic: hornBot, offset: vec(r * 0.78, r * 0.45) },
  );
  if (enraged) {
    const eyeTop = new Circle({ radius: r * 0.14, color: COLOR_ENRAGED_CORE });
    const eyeBot = new Circle({ radius: r * 0.14, color: COLOR_ENRAGED_CORE });
    members.push(
      {
        graphic: eyeTop,
        offset: vec(-eyeTop.width / 2 - 4, -coneTop.height / 2 - eyeTop.height / 2 - 2),
      },
      {
        graphic: eyeBot,
        offset: vec(-eyeBot.width / 2 - 4, coneBot.height / 2 - eyeBot.height / 2 + 2),
      },
    );
  }

  return new GraphicsGroup({
    useAnchor: false,
    members,
  });
}

function buildShieldFlashGraphic(r: number, colorHex: string): Graphic {
  const halo = new Circle({
    radius: r * 1.28,
    color: COLOR_SHIELD_FLASH_HALO,
    strokeColor: COLOR_SHIELD_GLOW,
    lineWidth: 2.5,
  });
  const body = new Circle({
    radius: r * 0.88,
    color: Color.fromHex(colorHex),
    strokeColor: COLOR_WHITE,
    lineWidth: 2.2,
  });
  const brightShield = new Polygon({
    points: [
      vec(0, -r * 1.1),
      vec(11, -r * 0.7),
      vec(14, 0),
      vec(11, r * 0.7),
      vec(0, r * 1.1),
      vec(-3, r * 0.78),
      vec(4, 0),
      vec(-3, -r * 0.78),
    ],
    color: COLOR_SHIELD_GLOW,
    strokeColor: COLOR_WHITE,
    lineWidth: 2.5,
  });
  return new GraphicsGroup({
    useAnchor: false,
    members: [
      { graphic: halo, offset: vec(-halo.width / 2, -halo.height / 2) },
      { graphic: body, offset: vec(-body.width / 2, -body.height / 2) },
      { graphic: brightShield, offset: vec(r * 0.5, -r * 1.1) },
    ],
  });
}

interface EnemyGraphicSet {
  readonly normal: Graphic;
  readonly flash: Graphic;
  readonly windup: Graphic;
  readonly enraged?: Graphic;
  readonly shieldFlash?: Graphic;
}

const enemyGraphicCache = new Map<EnemyArchetype, EnemyGraphicSet>();

export function clearEnemyGraphicCache(): void {
  enemyGraphicCache.clear();
}

function getEnemyGraphicSet(archetype: EnemyArchetype): EnemyGraphicSet {
  const cached = enemyGraphicCache.get(archetype);
  if (cached) {
    return cached;
  }
  const stats = ENEMY_STATS[archetype];
  const r = stats.radius;
  const normal = buildEnemyGraphic(archetype, r, stats.colorHex, false);
  const flash = new Circle({
    radius: r * 1.05,
    color: COLOR_WHITE,
    strokeColor: COLOR_FLASH_STROKE,
    lineWidth: 3,
  });
  const windup = new GraphicsGroup({
    useAnchor: false,
    members: [
      {
        graphic: new Circle({
          radius: r * 1.38,
          color: COLOR_CHARGE_AURA,
          strokeColor: COLOR_BOSS_GOLD,
          lineWidth: 2.5,
        }),
        offset: vec(-r * 1.38, -r * 1.38),
      },
      { graphic: normal, offset: vec(0, 0) },
    ],
  });
  const set: EnemyGraphicSet = {
    normal,
    flash,
    windup,
    enraged: isBossArchetype(archetype)
      ? buildEnemyGraphic(archetype, r, stats.colorHex, true)
      : undefined,
    shieldFlash: archetype === "shielded" ? buildShieldFlashGraphic(r, stats.colorHex) : undefined,
  };
  enemyGraphicCache.set(archetype, set);
  return set;
}

export function configureEnemyEntity(
  enemy: Actor,
  archetype: EnemyArchetype,
  x: number,
  y: number,
  hpOverride?: number,
): void {
  const stats = ENEMY_STATS[archetype];
  enemy.pos.setTo(x, y);
  enemy.vel.setTo(0, 0);
  enemy.rotation = 0;
  enemy.angularVelocity = 0;
  enemy.scale.setTo(1, 1);
  enemy.graphics.opacity = 1;
  enemy.graphics.use("default");
  enemy.graphics.isVisible = true;
  enemy.get(HealthComponent).reset(hpOverride ?? stats.hp);
  enemy.get(EnemyComponent).reset();
}

export function createEnemyEntity(
  archetype: EnemyArchetype,
  x: number,
  y: number,
  hpOverride?: number,
): Actor {
  const stats = ENEMY_STATS[archetype];

  const enemy = new Actor({
    pos: vec(x, y),
    z: isBossArchetype(archetype) ? 17 : 15,
    collisionType: CollisionType.PreventCollision,
  });

  const graphics = getEnemyGraphicSet(archetype);
  enemy.graphics.add("default", graphics.normal);
  enemy.graphics.add("flash", graphics.flash);
  enemy.graphics.add("windup", graphics.windup);
  if (graphics.enraged) {
    enemy.graphics.add("enraged", graphics.enraged);
  }
  if (graphics.shieldFlash) {
    enemy.graphics.add("shield_flash", graphics.shieldFlash);
  }
  enemy.graphics.use("default");

  enemy.addComponent(new HealthComponent(hpOverride ?? stats.hp));
  enemy.addComponent(new EnemyComponent(archetype));

  return enemy;
}
