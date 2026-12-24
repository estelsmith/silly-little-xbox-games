import { Actor, CollisionType, vec, type Graphic } from "excalibur";
import { createCrispCanvas } from "../../../shared/ui.ts";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { ENEMY_STATS, isBossArchetype, type EnemyArchetype } from "../config.ts";

const COLOR_WHITE = "#ffffff";
const COLOR_DARK = "#111827";
const COLOR_FLASH_STROKE = "#fef08a";
const COLOR_HORN = "#f8fafc";
const COLOR_SHIELD = "#67e8f9";
const COLOR_SHIELD_GLOW = "#ecfeff";
const COLOR_SHIELD_FLASH_HALO = "rgba(34, 211, 238, 0.45)";
const COLOR_PYRO_RING = "#713f12";
const COLOR_BOSS_GOLD = "#facc15";
const COLOR_CHARGE_AURA = "rgba(239, 68, 68, 0.35)";
const COLOR_ENRAGED_AURA = "rgba(239, 68, 68, 0.42)";
const COLOR_ENRAGED_EYE = "#ef4444";
const COLOR_ENRAGED_CORE = "#fef08a";
const COLOR_MOLTEN = "#dc2626";
const COLOR_MORTAR_STEEL = "#334155";

function fillAndStrokePoly(
  ctx: CanvasRenderingContext2D,
  pts: readonly (readonly [number, number])[],
  fill: string,
  stroke?: string,
  lineWidth = 2,
): void {
  const first = pts[0];
  if (!first) return;
  ctx.beginPath();
  ctx.moveTo(first[0], first[1]);
  for (let i = 1; i < pts.length; i += 1) {
    const p = pts[i];
    if (p) ctx.lineTo(p[0], p[1]);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function fillAndStrokeCircle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  fill: string,
  stroke?: string,
  lineWidth = 2,
): void {
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function fillAndStrokeRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  stroke?: string,
  lineWidth = 1.5,
): void {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  if (stroke) {
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.strokeRect(x, y, w, h);
  }
}

function drawEnemyBody(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  archetype: EnemyArchetype,
  r: number,
  colorHex: string,
  enraged: boolean,
): void {
  if (archetype === "rusher") {
    fillAndStrokePoly(
      ctx,
      [
        [cx + r * 1.35, cy],
        [cx - r * 0.95, cy - r * 0.95],
        [cx - r * 0.4, cy],
        [cx - r * 0.95, cy + r * 0.95],
      ],
      colorHex,
      COLOR_WHITE,
      2,
    );
    fillAndStrokeCircle(ctx, cx, cy, r * 0.35, COLOR_FLASH_STROKE);
    return;
  }

  if (archetype === "shooter") {
    fillAndStrokePoly(
      ctx,
      [
        [cx + r, cy],
        [cx, cy + r],
        [cx - r, cy],
        [cx, cy - r],
      ],
      colorHex,
      COLOR_WHITE,
      2.2,
    );
    fillAndStrokeRect(ctx, cx + r * 0.35, cy - 3.5, r * 0.85, 7, COLOR_WHITE, COLOR_DARK, 1.5);
    return;
  }

  if (archetype === "spreader") {
    fillAndStrokePoly(
      ctx,
      [
        [cx + r * 0.95, cy - r * 0.45],
        [cx + r * 0.95, cy + r * 0.45],
        [cx - r * 0.6, cy + r * 1.15],
        [cx - r * 1.0, cy],
        [cx - r * 0.6, cy - r * 1.15],
      ],
      colorHex,
      COLOR_WHITE,
      2.2,
    );
    fillAndStrokeRect(ctx, cx + r * 0.55, cy - 10, 12, 5, COLOR_WHITE);
    fillAndStrokeRect(ctx, cx + r * 0.55, cy + 5, 12, 5, COLOR_WHITE);
    return;
  }

  if (archetype === "brute") {
    const s = r * 0.42;
    fillAndStrokePoly(
      ctx,
      [
        [cx + r, cy - s],
        [cx + r, cy + s],
        [cx + s, cy + r],
        [cx - s, cy + r],
        [cx - r, cy + s],
        [cx - r, cy - s],
        [cx - s, cy - r],
        [cx + s, cy - r],
      ],
      colorHex,
      COLOR_WHITE,
      3,
    );
    fillAndStrokePoly(
      ctx,
      [
        [cx + r - 4, cy - r * 0.72 + 5],
        [cx + r - 4 + 13, cy - r * 0.72],
        [cx + r - 4 + 3, cy - r * 0.72 + 11],
      ],
      COLOR_HORN,
      COLOR_DARK,
      1.5,
    );
    fillAndStrokePoly(
      ctx,
      [
        [cx + r - 4, cy + r * 0.45 + 6],
        [cx + r - 4 + 13, cy + r * 0.45 + 11],
        [cx + r - 4 + 3, cy + r * 0.45],
      ],
      COLOR_HORN,
      COLOR_DARK,
      1.5,
    );
    return;
  }

  if (archetype === "pyro") {
    fillAndStrokeCircle(ctx, cx, cy, r, colorHex, COLOR_PYRO_RING, 3.5);
    fillAndStrokeCircle(ctx, cx, cy, r * 0.48, COLOR_MOLTEN, COLOR_FLASH_STROKE, 2);
    fillAndStrokePoly(
      ctx,
      [
        [cx + r - 1, cy - 4],
        [cx + r + 7, cy],
        [cx + r - 1, cy + 4],
      ],
      COLOR_FLASH_STROKE,
    );
    return;
  }

  if (archetype === "shielded") {
    fillAndStrokeCircle(ctx, cx, cy, r * 0.88, colorHex, COLOR_WHITE, 2.2);
    const sx = cx + r * 0.52 + 3;
    fillAndStrokePoly(
      ctx,
      [
        [sx, cy - r * 1.05],
        [sx + 9, cy - r * 0.65],
        [sx + 12, cy],
        [sx + 9, cy + r * 0.65],
        [sx, cy + r * 1.05],
        [sx - 3, cy + r * 0.75],
        [sx + 3, cy],
        [sx - 3, cy - r * 0.75],
      ],
      COLOR_SHIELD,
      COLOR_SHIELD_GLOW,
      2,
    );
    return;
  }

  if (archetype === "pyro_rig") {
    if (enraged) {
      fillAndStrokeCircle(ctx, cx, cy, r * 1.32, COLOR_ENRAGED_AURA, COLOR_ENRAGED_EYE, 2.5);
    }
    const s = r * 0.45;
    fillAndStrokePoly(
      ctx,
      [
        [cx + r, cy - s],
        [cx + r, cy + s],
        [cx + s, cy + r],
        [cx - s, cy + r],
        [cx - r, cy + s],
        [cx - r, cy - s],
        [cx - s, cy - r],
        [cx + s, cy - r],
      ],
      enraged ? COLOR_MOLTEN : colorHex,
      enraged ? COLOR_ENRAGED_CORE : COLOR_BOSS_GOLD,
      4,
    );
    fillAndStrokeRect(ctx, cx - 12, cy - r - 4, 24, 12, COLOR_MORTAR_STEEL, COLOR_BOSS_GOLD, 2);
    fillAndStrokeRect(ctx, cx - 12, cy + r - 8, 24, 12, COLOR_MORTAR_STEEL, COLOR_BOSS_GOLD, 2);
    fillAndStrokePoly(
      ctx,
      [
        [cx + r - 4, cy - 10],
        [cx + r + 12, cy - 6],
        [cx + r + 12, cy + 6],
        [cx + r - 4, cy + 10],
      ],
      COLOR_BOSS_GOLD,
      COLOR_DARK,
      2,
    );
    fillAndStrokeCircle(
      ctx,
      cx,
      cy,
      r * 0.44,
      enraged ? COLOR_ENRAGED_CORE : COLOR_MOLTEN,
      COLOR_BOSS_GOLD,
      3,
    );
    fillAndStrokeCircle(ctx, cx, cy, r * 0.22, enraged ? COLOR_WHITE : COLOR_ENRAGED_CORE);
    return;
  }

  // Boss 1: "THE AMP GOLEM" — massive horned speaker stack
  if (enraged) {
    fillAndStrokeCircle(ctx, cx, cy, r * 1.32, COLOR_ENRAGED_AURA, COLOR_ENRAGED_EYE, 2.5);
  }
  const cSize = r * 1.85;
  fillAndStrokeRect(
    ctx,
    cx - cSize / 2,
    cy - cSize / 2,
    cSize,
    cSize,
    colorHex,
    enraged ? COLOR_ENRAGED_CORE : COLOR_BOSS_GOLD,
    4,
  );
  const coneYOffset = r * 0.34 + 2;
  fillAndStrokeCircle(
    ctx,
    cx - 4,
    cy - coneYOffset,
    r * 0.34,
    enraged ? COLOR_ENRAGED_EYE : COLOR_DARK,
    enraged ? COLOR_ENRAGED_CORE : COLOR_BOSS_GOLD,
    2.5,
  );
  fillAndStrokeCircle(
    ctx,
    cx - 4,
    cy + coneYOffset,
    r * 0.34,
    enraged ? COLOR_ENRAGED_EYE : COLOR_DARK,
    enraged ? COLOR_ENRAGED_CORE : COLOR_BOSS_GOLD,
    2.5,
  );
  fillAndStrokePoly(
    ctx,
    [
      [cx + r * 0.78, cy - r * 0.75 + 10],
      [cx + r * 0.78 + 20, cy - r * 0.75],
      [cx + r * 0.78 + 4, cy - r * 0.75 + 20],
    ],
    COLOR_HORN,
    COLOR_DARK,
    2,
  );
  fillAndStrokePoly(
    ctx,
    [
      [cx + r * 0.78, cy + r * 0.45 + 10],
      [cx + r * 0.78 + 20, cy + r * 0.45 + 20],
      [cx + r * 0.78 + 4, cy + r * 0.45],
    ],
    COLOR_HORN,
    COLOR_DARK,
    2,
  );
  if (enraged) {
    fillAndStrokeCircle(ctx, cx - 4, cy - coneYOffset, r * 0.14, COLOR_ENRAGED_CORE);
    fillAndStrokeCircle(ctx, cx - 4, cy + coneYOffset, r * 0.14, COLOR_ENRAGED_CORE);
  }
}

function enemyCanvasSize(r: number): number {
  return Math.ceil(Math.max(r * 1.55, r + 24) + 6) * 2;
}

function buildEnemyGraphic(
  archetype: EnemyArchetype,
  r: number,
  colorHex: string,
  enraged = false,
): Graphic {
  const size = enemyCanvasSize(r);
  const c = size / 2;
  return createCrispCanvas({
    width: size,
    height: size,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      drawEnemyBody(ctx, c, c, archetype, r, colorHex, enraged);
    },
  });
}

function buildEnemyWindupGraphic(archetype: EnemyArchetype, r: number, colorHex: string): Graphic {
  const size = enemyCanvasSize(r);
  const c = size / 2;
  return createCrispCanvas({
    width: size,
    height: size,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      fillAndStrokeCircle(ctx, c, c, r * 1.38, COLOR_CHARGE_AURA, COLOR_BOSS_GOLD, 2.5);
      drawEnemyBody(ctx, c, c, archetype, r, colorHex, false);
    },
  });
}

function buildEnemyFlashGraphic(r: number): Graphic {
  const size = enemyCanvasSize(r);
  const c = size / 2;
  return createCrispCanvas({
    width: size,
    height: size,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      fillAndStrokeCircle(ctx, c, c, r * 1.05, COLOR_WHITE, COLOR_FLASH_STROKE, 3);
    },
  });
}

function buildShieldFlashGraphic(r: number, colorHex: string): Graphic {
  const size = enemyCanvasSize(r);
  const c = size / 2;
  return createCrispCanvas({
    width: size,
    height: size,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      fillAndStrokeCircle(ctx, c, c, r * 1.28, COLOR_SHIELD_FLASH_HALO, COLOR_SHIELD_GLOW, 2.5);
      fillAndStrokeCircle(ctx, c, c, r * 0.88, colorHex, COLOR_WHITE, 2.2);
      const sx = c + r * 0.5 + 3;
      fillAndStrokePoly(
        ctx,
        [
          [sx, c - r * 1.1],
          [sx + 11, c - r * 0.7],
          [sx + 14, c],
          [sx + 11, c + r * 0.7],
          [sx, c + r * 1.1],
          [sx - 3, c + r * 0.78],
          [sx + 4, c],
          [sx - 3, c - r * 0.78],
        ],
        COLOR_SHIELD_GLOW,
        COLOR_WHITE,
        2.5,
      );
    },
  });
}

interface EnemyGraphicSet {
  readonly normal: Graphic;
  readonly flash: Graphic;
  readonly windup?: Graphic;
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
  const set: EnemyGraphicSet = {
    normal: buildEnemyGraphic(archetype, r, stats.colorHex, false),
    flash: buildEnemyFlashGraphic(r),
    windup:
      archetype === "brute" || archetype === "boss"
        ? buildEnemyWindupGraphic(archetype, r, stats.colorHex)
        : undefined,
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
  const defaultGraphic = getEnemyGraphicSet(archetype).normal;
  if (enemy.graphics.current !== defaultGraphic) {
    enemy.graphics.use("default");
  }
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
  if (graphics.windup) {
    enemy.graphics.add("windup", graphics.windup);
  }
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
