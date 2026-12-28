import { ENEMIES } from "./catalog.ts";
import {
  PLAYER_RADIUS,
  ROLL_IFRAME_SEC,
  WALL_MARGIN_BOTTOM,
  WALL_MARGIN_TOP,
  WALL_MARGIN_X,
} from "./constants.ts";
import type {
  BeamState,
  BossKind,
  ChamberNumber,
  EnemyKind,
  EnemyState,
  HazardState,
  PlayerState,
  ProjectileState,
  RectBox,
  RoomData,
  SimEvent,
} from "./types.ts";

export type EnemyBulletVisual =
  "enemy-red" | "enemy-orange" | "enemy-magenta" | "enemy-large" | "enemy-jammed";

export interface EnemyBulletOptions {
  readonly bouncesLeft?: number;
  readonly homingStrength?: number;
  readonly pauseRedirectSec?: number;
  readonly curveRadPerSec?: number;
  readonly splitIntoEnemyRing?: boolean;
  readonly jammed?: boolean;
  readonly maxAgeSec?: number;
  readonly explosiveRadius?: number;
}

interface FlowFieldLike {
  sampleDirection(x: number, y: number, out: { x: number; y: number }): boolean;
}

export interface AiCombatContext {
  readonly room: RoomData;
  readonly player: PlayerState;
  readonly enemies: readonly EnemyState[];
  readonly projectiles: readonly ProjectileState[];
  readonly chamber: ChamberNumber;
  readonly dtSec: number;
  readonly rng: () => number;
  readonly flowField?: FlowFieldLike | null;
  readonly sampleFlowDir?: (x: number, y: number, out: { x: number; y: number }) => boolean;
  readonly hasLineOfSight?: (
    room: RoomData,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ) => boolean;
  readonly computeSeparation?: (
    enemies: readonly EnemyState[],
    selfIndex: number,
    out: { x: number; y: number },
  ) => void;
  readonly moveEntity?: (entity: EnemyState, dx: number, dy: number, blockPits: boolean) => void;
  readonly spawnEnemyBullet: (
    x: number,
    y: number,
    angle: number,
    speed: number,
    radius: number,
    visual: EnemyBulletVisual,
    opts?: EnemyBulletOptions,
  ) => void;
  readonly spawnEnemy: (
    kind: EnemyKind | BossKind,
    isBoss: boolean,
    x: number,
    y: number,
    opts?: { readonly hostile?: boolean; readonly jammed?: boolean },
  ) => EnemyState | null;
  readonly queueSummonSigil?: (kind: EnemyKind, x: number, y: number) => void;
  readonly spawnHazard: (
    kind: HazardState["kind"],
    x: number,
    y: number,
    radius: number,
    durationSec: number,
    sourceLabel?: string,
  ) => void;
  readonly spawnBeam: (beam: BeamState) => void;
  readonly spawnExplosion: (
    x: number,
    y: number,
    radius: number,
    damagePlayer?: boolean,
    sourceLabel?: string,
  ) => void;
  readonly damagePlayer?: (sourceLabel: string, fullHeart?: boolean) => void;
  readonly knockbackPlayer?: (dx: number, dy: number) => void;
  readonly addScreenShake?: (amount: number) => void;
  readonly emit: (ev: SimEvent) => void;
}

interface MutableBulletOptions {
  bouncesLeft: number | undefined;
  homingStrength: number | undefined;
  pauseRedirectSec: number | undefined;
  curveRadPerSec: number | undefined;
  splitIntoEnemyRing: boolean | undefined;
  jammed: boolean | undefined;
  maxAgeSec: number | undefined;
  explosiveRadius: number | undefined;
}

const JAMMED_FIRE_RATE_MULT = 1.3;
const JAMMED_BULLET_SPEED_MULT = 1.18;
const JAMMED_MOVE_SPEED_MULT = 1.12;
const CHILL_MOVE_MULT = 0.62;
const CHILL_RATE_MULT = 0.7;

const BOOKLLET_OFFSETS: readonly (readonly [number, number])[] = [
  [0, 0],
  [14, 0],
  [-14, 0],
  [0, 14],
  [0, -14],
];

const JAMMED_ONLY_OPTS: EnemyBulletOptions = { jammed: true };

// Pre-allocated zero-churn scratch objects (reused synchronously within each tick)
const SCRATCH_FLOW = { x: 0, y: 0 };
const SCRATCH_SEP = { x: 0, y: 0 };
const SCRATCH_POS = { x: 0, y: 0 };
const SCRATCH_RAY = { x: 0, y: 0 };
const SCRATCH_OPTS: MutableBulletOptions = {
  bouncesLeft: undefined,
  homingStrength: undefined,
  pauseRedirectSec: undefined,
  curveRadPerSec: undefined,
  splitIntoEnemyRing: undefined,
  jammed: undefined,
  maxAgeSec: undefined,
  explosiveRadius: undefined,
};

function clampScalar(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) {
    a -= Math.PI * 2;
  }
  while (a < -Math.PI) {
    a += Math.PI * 2;
  }
  return a;
}

export function isEnemyFlying(kind: EnemyKind | BossKind): boolean {
  return (
    kind === "bullet-bat" ||
    kind === "bookllet" ||
    kind === "beadie" ||
    kind === "beholster" ||
    kind === "high-dragun"
  );
}

export function dealsContactDamage(enemy: EnemyState): boolean {
  if (!enemy.alive || !enemy.hostile) {
    return false;
  }
  if (enemy.airborneSec > 0 || enemy.skullReviveSec > 0) {
    return false;
  }
  if (enemy.kind === "rubber-kin" || enemy.kind === "dragun-knife") {
    return false;
  }
  return true;
}

export function isPlayerAirborneState(player: PlayerState): boolean {
  return player.isRolling && player.rollElapsedSec <= ROLL_IFRAME_SEC && !player.tableSliding;
}

export function getEnemyTelegraphDuration(kind: EnemyKind | BossKind, isBoss: boolean): number {
  if (isBoss) {
    switch (kind as BossKind) {
      case "beholster":
      case "gorgun":
      case "high-dragun":
        return 0.45;
      case "bullet-king":
      case "trigger-smiley":
      case "trigger-shades":
      case "gatling-gull":
      case "cannonbalrog":
      case "kill-pillar":
        return 0.36;
    }
  }
  switch (kind as EnemyKind) {
    case "sniper-shell":
      return 0.85;
    case "gun-nut":
      return 0.62;
    case "pinhead":
      return 0.55;
    case "shelleton":
      return 0.54;
    case "cubulon":
      return 0.52;
    case "bullet-bat":
      return 0.5;
    case "red-shotgun":
    case "blue-shotgun":
    case "bookllet":
      return 0.48;
    case "lead-maiden":
      return 0.46;
    case "blobulon":
    case "chest-mimic":
      return 0.44;
    case "gun-cultist":
    case "phaser-spider":
      return 0.42;
    case "bullet-kin":
    case "chancellor":
    case "mini-blobulon":
    case "rubber-kin":
    case "veteran-kin":
    case "beadie":
    case "dragun-knife":
      return 0.36;
    case "spent":
      return 0.28;
  }
}

export function clampPointInRoom(
  room: Pick<RoomData, "width" | "height">,
  x: number,
  y: number,
  radius: number,
  out: { x: number; y: number },
): void {
  out.x = clampScalar(x, WALL_MARGIN_X + radius, room.width - WALL_MARGIN_X - radius);
  out.y = clampScalar(y, WALL_MARGIN_TOP + radius, room.height - WALL_MARGIN_BOTTOM - radius);
}

function circleIntersectsRect(cx: number, cy: number, radius: number, box: RectBox): boolean {
  const closestX = clampScalar(cx, box.x, box.x + box.w);
  const closestY = clampScalar(cy, box.y, box.y + box.h);
  const dx = cx - closestX;
  const dy = cy - closestY;
  return dx * dx + dy * dy < radius * radius;
}

export function isCircleClearOfRoom(
  room: RoomData,
  x: number,
  y: number,
  radius: number,
  blockPits: boolean,
): boolean {
  if (
    x < WALL_MARGIN_X + radius ||
    x > room.width - WALL_MARGIN_X - radius ||
    y < WALL_MARGIN_TOP + radius ||
    y > room.height - WALL_MARGIN_BOTTOM - radius
  ) {
    return false;
  }
  const pillars = room.pillarBoxes;
  for (let i = 0; i < pillars.length; i += 1) {
    const box = pillars[i];
    if (box && circleIntersectsRect(x, y, radius, box)) {
      return false;
    }
  }
  const voids = room.voidBoxes;
  for (let i = 0; i < voids.length; i += 1) {
    const box = voids[i];
    if (box && circleIntersectsRect(x, y, radius, box)) {
      return false;
    }
  }
  if (blockPits) {
    const pits = room.pitBoxes;
    for (let i = 0; i < pits.length; i += 1) {
      const box = pits[i];
      if (box && circleIntersectsRect(x, y, radius, box)) {
        return false;
      }
    }
  }
  if (room.shopCounterBox && circleIntersectsRect(x, y, radius, room.shopCounterBox)) {
    return false;
  }
  return true;
}

function resolveCircleVsBoxInPlace(
  entity: { x: number; y: number },
  radius: number,
  box: RectBox,
): void {
  const x = entity.x;
  const y = entity.y;
  const closestX = clampScalar(x, box.x, box.x + box.w);
  const closestY = clampScalar(y, box.y, box.y + box.h);
  const dx = x - closestX;
  const dy = y - closestY;
  const distSq = dx * dx + dy * dy;
  if (distSq >= radius * radius) {
    return;
  }
  if (distSq > 0.0001) {
    const dist = Math.sqrt(distSq);
    const push = radius - dist;
    entity.x = x + (dx / dist) * push;
    entity.y = y + (dy / dist) * push;
    return;
  }
  const leftDist = x - box.x;
  const rightDist = box.x + box.w - x;
  const topDist = y - box.y;
  const bottomDist = box.y + box.h - y;
  const minPen = Math.min(leftDist, rightDist, topDist, bottomDist);
  if (minPen === leftDist) {
    entity.x = box.x - radius;
  } else if (minPen === rightDist) {
    entity.x = box.x + box.w + radius;
  } else if (minPen === topDist) {
    entity.y = box.y - radius;
  } else {
    entity.y = box.y + box.h + radius;
  }
}

export function moveEnemyInRoom(
  enemy: EnemyState,
  dx: number,
  dy: number,
  blockPits: boolean,
  ctx: AiCombatContext,
): void {
  if (ctx.moveEntity) {
    ctx.moveEntity(enemy, dx, dy, blockPits);
    return;
  }
  const room = ctx.room;
  const r = enemy.radius;
  enemy.x += dx;
  enemy.y += dy;
  clampPointInRoom(room, enemy.x, enemy.y, r, SCRATCH_POS);
  enemy.x = SCRATCH_POS.x;
  enemy.y = SCRATCH_POS.y;

  const pillars = room.pillarBoxes;
  for (let i = 0; i < pillars.length; i += 1) {
    const box = pillars[i];
    if (box) {
      resolveCircleVsBoxInPlace(enemy, r, box);
    }
  }
  const voids = room.voidBoxes;
  for (let i = 0; i < voids.length; i += 1) {
    const box = voids[i];
    if (box) {
      resolveCircleVsBoxInPlace(enemy, r, box);
    }
  }
  if (blockPits) {
    const pits = room.pitBoxes;
    for (let i = 0; i < pits.length; i += 1) {
      const box = pits[i];
      if (box) {
        resolveCircleVsBoxInPlace(enemy, r, box);
      }
    }
  }
  const tables = room.tables;
  for (let i = 0; i < tables.length; i += 1) {
    const table = tables[i];
    if (table && !table.broken) {
      resolveCircleVsBoxInPlace(enemy, r, table.box);
    }
  }
  if (room.shopCounterBox) {
    resolveCircleVsBoxInPlace(enemy, r, room.shopCounterBox);
  }
  clampPointInRoom(room, enemy.x, enemy.y, r, SCRATCH_POS);
  enemy.x = SCRATCH_POS.x;
  enemy.y = SCRATCH_POS.y;
}

function segmentIntersectsBox(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  box: RectBox,
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (x1 < box.x || x1 > box.x + box.w) {
      return false;
    }
  } else {
    const invD = 1 / dx;
    let t1 = (box.x - x1) * invD;
    let t2 = (box.x + box.w - x1) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) {
      tMin = t1;
    }
    if (t2 < tMax) {
      tMax = t2;
    }
    if (tMin > tMax) {
      return false;
    }
  }

  if (Math.abs(dy) < 1e-8) {
    if (y1 < box.y || y1 > box.y + box.h) {
      return false;
    }
  } else {
    const invD = 1 / dy;
    let t1 = (box.y - y1) * invD;
    let t2 = (box.y + box.h - y1) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) {
      tMin = t1;
    }
    if (t2 < tMax) {
      tMax = t2;
    }
    if (tMin > tMax) {
      return false;
    }
  }

  return tMax >= tMin;
}

function checkLineOfSight(
  ctx: AiCombatContext,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): boolean {
  if (ctx.hasLineOfSight) {
    return ctx.hasLineOfSight(ctx.room, x1, y1, x2, y2);
  }
  const pillars = ctx.room.pillarBoxes;
  for (let i = 0; i < pillars.length; i += 1) {
    const box = pillars[i];
    if (box && segmentIntersectsBox(x1, y1, x2, y2, box)) {
      return false;
    }
  }
  const voids = ctx.room.voidBoxes;
  for (let i = 0; i < voids.length; i += 1) {
    const box = voids[i];
    if (box && segmentIntersectsBox(x1, y1, x2, y2, box)) {
      return false;
    }
  }
  return true;
}

function rayBoxEnterT(
  x1: number,
  y1: number,
  dx: number,
  dy: number,
  maxT: number,
  box: RectBox,
): number {
  let tMin = 0;
  let tMax = maxT;

  if (Math.abs(dx) < 1e-8) {
    if (x1 < box.x || x1 > box.x + box.w) {
      return maxT;
    }
  } else {
    const invD = 1 / dx;
    let t1 = (box.x - x1) * invD;
    let t2 = (box.x + box.w - x1) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) {
      tMin = t1;
    }
    if (t2 < tMax) {
      tMax = t2;
    }
    if (tMin > tMax) {
      return maxT;
    }
  }

  if (Math.abs(dy) < 1e-8) {
    if (y1 < box.y || y1 > box.y + box.h) {
      return maxT;
    }
  } else {
    const invD = 1 / dy;
    let t1 = (box.y - y1) * invD;
    let t2 = (box.y + box.h - y1) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) {
      tMin = t1;
    }
    if (t2 < tMax) {
      tMax = t2;
    }
    if (tMin > tMax) {
      return maxT;
    }
  }

  return tMin >= 0 && tMin < maxT ? tMin : maxT;
}

export function raycastRoomEndpoint(
  room: RoomData,
  x1: number,
  y1: number,
  angle: number,
  maxRange: number,
  out: { x: number; y: number },
): void {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let bestT = maxRange;
  const minX = WALL_MARGIN_X;
  const maxX = room.width - WALL_MARGIN_X;
  const minY = WALL_MARGIN_TOP;
  const maxY = room.height - WALL_MARGIN_BOTTOM;

  if (dx > 1e-6) {
    const tx = (maxX - x1) / dx;
    if (tx < bestT) {
      bestT = tx;
    }
  } else if (dx < -1e-6) {
    const tx = (minX - x1) / dx;
    if (tx < bestT) {
      bestT = tx;
    }
  }
  if (dy > 1e-6) {
    const ty = (maxY - y1) / dy;
    if (ty < bestT) {
      bestT = ty;
    }
  } else if (dy < -1e-6) {
    const ty = (minY - y1) / dy;
    if (ty < bestT) {
      bestT = ty;
    }
  }

  const pillars = room.pillarBoxes;
  for (let i = 0; i < pillars.length; i += 1) {
    const box = pillars[i];
    if (box) {
      bestT = rayBoxEnterT(x1, y1, dx, dy, bestT, box);
    }
  }
  const voids = room.voidBoxes;
  for (let i = 0; i < voids.length; i += 1) {
    const box = voids[i];
    if (box) {
      bestT = rayBoxEnterT(x1, y1, dx, dy, bestT, box);
    }
  }

  if (bestT < 0) {
    bestT = 0;
  }
  out.x = x1 + dx * bestT;
  out.y = y1 + dy * bestT;
}

export function pointToSegmentDistSq(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const sx = x2 - x1;
  const sy = y2 - y1;
  const lenSq = sx * sx + sy * sy;
  if (lenSq < 1e-6) {
    const dx = px - x1;
    const dy = py - y1;
    return dx * dx + dy * dy;
  }
  const t = clampScalar(((px - x1) * sx + (py - y1) * sy) / lenSq, 0, 1);
  const cx = x1 + sx * t;
  const cy = y1 + sy * t;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

function sampleFlow(
  ctx: AiCombatContext,
  x: number,
  y: number,
  out: { x: number; y: number },
): boolean {
  if (ctx.sampleFlowDir) {
    return ctx.sampleFlowDir(x, y, out);
  }
  if (ctx.flowField) {
    return ctx.flowField.sampleDirection(x, y, out);
  }
  return false;
}

function sampleSeparation(
  ctx: AiCombatContext,
  selfIndex: number,
  out: { x: number; y: number },
): void {
  if (ctx.computeSeparation) {
    ctx.computeSeparation(ctx.enemies, selfIndex, out);
    return;
  }
  const self = ctx.enemies[selfIndex];
  out.x = 0;
  out.y = 0;
  if (!self) {
    return;
  }
  const enemies = ctx.enemies;
  for (let i = 0; i < enemies.length; i += 1) {
    if (i === selfIndex) {
      continue;
    }
    const other = enemies[i];
    if (!other || !other.alive || other.airborneSec > 0) {
      continue;
    }
    const dx = self.x - other.x;
    const dy = self.y - other.y;
    const minDist = self.radius + other.radius + 14;
    const dSq = dx * dx + dy * dy;
    if (dSq > 0.0001 && dSq < minDist * minDist) {
      const dist = Math.sqrt(dSq);
      const strength = (minDist - dist) / minDist;
      out.x += (dx / dist) * strength;
      out.y += (dy / dist) * strength;
    }
  }
}

export function fireSingleBullet(
  ctx: AiCombatContext,
  enemy: Pick<EnemyState, "jammed">,
  x: number,
  y: number,
  angle: number,
  baseSpeed: number,
  radius: number,
  baseVisual: EnemyBulletVisual,
  opts?: EnemyBulletOptions,
): void {
  const jammed = enemy.jammed || opts?.jammed === true;
  const speed = enemy.jammed ? baseSpeed * JAMMED_BULLET_SPEED_MULT : baseSpeed;
  const visual: EnemyBulletVisual = jammed ? "enemy-jammed" : baseVisual;

  if (!opts) {
    ctx.spawnEnemyBullet(x, y, angle, speed, radius, visual, jammed ? JAMMED_ONLY_OPTS : undefined);
    return;
  }
  SCRATCH_OPTS.bouncesLeft = opts.bouncesLeft;
  SCRATCH_OPTS.homingStrength = opts.homingStrength;
  SCRATCH_OPTS.pauseRedirectSec = opts.pauseRedirectSec;
  SCRATCH_OPTS.curveRadPerSec = opts.curveRadPerSec;
  SCRATCH_OPTS.splitIntoEnemyRing = opts.splitIntoEnemyRing;
  SCRATCH_OPTS.jammed = jammed ? true : undefined;
  SCRATCH_OPTS.maxAgeSec = opts.maxAgeSec;
  SCRATCH_OPTS.explosiveRadius = opts.explosiveRadius;
  ctx.spawnEnemyBullet(x, y, angle, speed, radius, visual, SCRATCH_OPTS);
}

export function spawnEnemySpread(
  ctx: AiCombatContext,
  enemy: Pick<EnemyState, "jammed">,
  x: number,
  y: number,
  centerAngle: number,
  count: number,
  arcRad: number,
  baseSpeed: number,
  radius: number,
  baseVisual: EnemyBulletVisual,
  opts?: EnemyBulletOptions,
): void {
  for (let i = 0; i < count; i += 1) {
    const t = count > 1 ? i / (count - 1) - 0.5 : 0;
    fireSingleBullet(
      ctx,
      enemy,
      x,
      y,
      centerAngle + t * arcRad,
      baseSpeed,
      radius,
      baseVisual,
      opts,
    );
  }
}

export function spawnEnemyRing(
  ctx: AiCombatContext,
  enemy: Pick<EnemyState, "jammed">,
  x: number,
  y: number,
  count: number,
  offsetRad: number,
  baseSpeed: number,
  radius: number,
  baseVisual: EnemyBulletVisual,
  opts?: EnemyBulletOptions,
): void {
  for (let i = 0; i < count; i += 1) {
    const angle = offsetRad + (i / count) * Math.PI * 2;
    fireSingleBullet(ctx, enemy, x, y, angle, baseSpeed, radius, baseVisual, opts);
  }
}

function findBlinkSpot(
  room: RoomData,
  playerX: number,
  playerY: number,
  radius: number,
  rng: () => number,
  out: { x: number; y: number },
): boolean {
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const angle = rng() * Math.PI * 2;
    const dist = 155 + rng() * 125;
    const tx = playerX + Math.cos(angle) * dist;
    const ty = playerY + Math.sin(angle) * dist;
    if (isCircleClearOfRoom(room, tx, ty, radius + 6, true)) {
      out.x = tx;
      out.y = ty;
      return true;
    }
  }
  return false;
}

function emitEnemyVocalForKind(kind: EnemyKind, x: number, y: number, ctx: AiCombatContext): void {
  switch (kind) {
    case "bullet-kin":
    case "veteran-kin":
    case "pinhead":
    case "rubber-kin":
    case "spent":
    case "chancellor":
      ctx.emit({ type: "enemy-vocal", cue: "kin", x, y });
      break;
    case "red-shotgun":
    case "blue-shotgun":
    case "gun-nut":
    case "lead-maiden":
      ctx.emit({ type: "enemy-vocal", cue: "shotgun", x, y });
      break;
    case "blobulon":
    case "mini-blobulon":
    case "cubulon":
      ctx.emit({ type: "enemy-vocal", cue: "blob", x, y });
      break;
    case "bookllet":
    case "gun-cultist":
    case "phaser-spider":
    case "shelleton":
      ctx.emit({ type: "enemy-vocal", cue: "book", x, y });
      break;
    case "bullet-bat":
    case "beadie":
      ctx.emit({ type: "enemy-vocal", cue: "bat", x, y });
      break;
    case "sniper-shell":
      ctx.emit({ type: "enemy-vocal", cue: "sniper-lock", x, y });
      break;
    case "chest-mimic":
      ctx.emit({ type: "enemy-vocal", cue: "mimic", x, y });
      break;
    case "dragun-knife":
      break;
  }
}

function computePredictiveAimAngle(
  enemy: EnemyState,
  player: PlayerState,
  dist: number,
  bulletSpeed: number,
): number {
  const leadTime = clampScalar(dist / Math.max(bulletSpeed, 120), 0.08, 0.72);
  const leadX = player.x + player.vx * leadTime * 0.85;
  const leadY = player.y + player.vy * leadTime * 0.85;
  return Math.atan2(leadY - enemy.y, leadX - enemy.x);
}

function fireCubulonSquareWall(enemy: EnemyState, ctx: AiCombatContext): void {
  // Authentic 4-sided expanding square bullet perimeter (16 bullets, speed scaled by corner hypot)
  const rot = (enemy.attackIndex % 2) * (Math.PI * 0.25);
  const baseSpeed = 172;
  for (let side = 0; side < 4; side += 1) {
    const perp = rot + side * (Math.PI * 0.5);
    const tan = perp + Math.PI * 0.5;
    const cp = Math.cos(perp);
    const sp = Math.sin(perp);
    const ct = Math.cos(tan);
    const st = Math.sin(tan);
    for (let k = 0; k < 4; k += 1) {
      const u = -1 + (k / 4) * 2;
      const vx = cp + u * ct;
      const vy = sp + u * st;
      const mag = Math.hypot(vx, vy);
      const angle = Math.atan2(vy, vx);
      fireSingleBullet(ctx, enemy, enemy.x, enemy.y, angle, baseSpeed * mag, 6, "enemy-orange");
    }
  }
}

const LEAD_MAIDEN_ARROW_OPTS: EnemyBulletOptions = {
  pauseRedirectSec: 0.55,
  homingStrength: 2.1,
  maxAgeSec: 4.8,
};

const MIMIC_JAMMED_OPTS: EnemyBulletOptions = {
  jammed: true,
  maxAgeSec: 4.2,
};

function fireRegularEnemyPattern(enemy: EnemyState, kind: EnemyKind, ctx: AiCombatContext): void {
  const room = ctx.room;
  const player = ctx.player;
  const angle = enemy.aimAngle;
  const dist = Math.hypot(player.x - enemy.x, player.y - enemy.y) || 1;
  const speedMult = enemy.jammed ? JAMMED_BULLET_SPEED_MULT : 1.0;

  switch (kind) {
    case "bullet-kin":
      fireSingleBullet(ctx, enemy, enemy.x, enemy.y, angle, 245, 6, "enemy-red");
      break;
    case "red-shotgun":
      spawnEnemySpread(ctx, enemy, enemy.x, enemy.y, angle, 5, 0.52, 225, 6, "enemy-red");
      break;
    case "blue-shotgun":
      spawnEnemySpread(ctx, enemy, enemy.x, enemy.y, angle, 6, 0.64, 215, 6, "enemy-orange");
      break;
    case "bullet-bat":
      enemy.dodgeRollSec = 0.42;
      spawnEnemySpread(ctx, enemy, enemy.x, enemy.y, angle, 2, 0.24, 275, 5.5, "enemy-red");
      break;
    case "bookllet": {
      for (let i = 0; i < BOOKLLET_OFFSETS.length; i += 1) {
        const pair = BOOKLLET_OFFSETS[i];
        if (!pair) {
          continue;
        }
        const bx = enemy.x + pair[0];
        const by = enemy.y + pair[1];
        if (isCircleClearOfRoom(room, bx, by, 6, false)) {
          fireSingleBullet(ctx, enemy, bx, by, angle, 230, 6, "enemy-magenta");
        } else {
          clampPointInRoom(room, enemy.x, enemy.y, 6, SCRATCH_POS);
          fireSingleBullet(
            ctx,
            enemy,
            SCRATCH_POS.x,
            SCRATCH_POS.y,
            angle,
            230,
            6,
            "enemy-magenta",
          );
        }
      }
      break;
    }
    case "blobulon":
      spawnEnemySpread(ctx, enemy, enemy.x, enemy.y, angle, 3, 0.48, 185, 6.5, "enemy-orange");
      break;
    case "mini-blobulon":
      fireSingleBullet(ctx, enemy, enemy.x, enemy.y, angle, 195, 5.5, "enemy-orange");
      break;
    case "gun-nut":
      // Authentic 15-bullet 90-degree (PI/2) crescent greatsword wave: 9 outer + 6 inner
      spawnEnemySpread(
        ctx,
        enemy,
        enemy.x,
        enemy.y,
        angle,
        9,
        Math.PI * 0.5,
        220,
        6.5,
        "enemy-orange",
      );
      spawnEnemySpread(ctx, enemy, enemy.x, enemy.y, angle, 6, Math.PI * 0.36, 190, 6, "enemy-red");
      break;
    case "gun-cultist":
      fireSingleBullet(ctx, enemy, enemy.x, enemy.y, angle - 0.08, 285, 6, "enemy-magenta");
      fireSingleBullet(ctx, enemy, enemy.x, enemy.y, angle, 305, 6, "enemy-magenta");
      fireSingleBullet(ctx, enemy, enemy.x, enemy.y, angle + 0.08, 285, 6, "enemy-magenta");
      break;
    case "chancellor":
      spawnEnemySpread(ctx, enemy, enemy.x, enemy.y, angle, 3, 0.35, 250, 6, "enemy-orange");
      break;
    case "pinhead": {
      // Fuse finished -> self-destruct into 10-bullet radial shrapnel ring + explosion
      enemy.alive = false;
      enemy.hp = 0;
      spawnEnemyRing(ctx, enemy, enemy.x, enemy.y, 10, angle, 215, 6, "enemy-orange");
      ctx.spawnExplosion(enemy.x, enemy.y, 58, true, "Fuse Runner");
      ctx.addScreenShake?.(6);
      ctx.emit({ type: "enemy-fire", x: enemy.x, y: enemy.y, aimAngle: angle, enemyKind: kind });
      ctx.emit({ type: "enemy-kill", x: enemy.x, y: enemy.y, isBoss: false, enemyKind: kind });
      return;
    }
    case "rubber-kin":
      // Launches a high-knockback elastic charge dash (0 direct contact damage)
      enemy.dodgeRollSec = 0.38;
      enemy.chargeDirX = Math.cos(angle);
      enemy.chargeDirY = Math.sin(angle);
      return;
    case "spent":
      // Shambling melee lunge without projectiles
      enemy.dodgeRollSec = 0.24;
      enemy.chargeDirX = Math.cos(angle);
      enemy.chargeDirY = Math.sin(angle);
      return;
    case "cubulon":
      fireCubulonSquareWall(enemy, ctx);
      break;
    case "lead-maiden":
      // Fires pausing-then-homing arrow spread while shell is open
      spawnEnemyRing(
        ctx,
        enemy,
        enemy.x,
        enemy.y,
        8,
        angle + (enemy.attackIndex % 3) * 0.22,
        210,
        6,
        "enemy-magenta",
        LEAD_MAIDEN_ARROW_OPTS,
      );
      break;
    case "veteran-kin": {
      // Predictive lead-aim rifle burst using player velocity
      const leadAngle = computePredictiveAimAngle(enemy, player, dist, 290 * speedMult);
      fireSingleBullet(ctx, enemy, enemy.x, enemy.y, leadAngle, 295, 6, "enemy-orange");
      fireSingleBullet(
        ctx,
        enemy,
        enemy.x,
        enemy.y,
        angle + normalizeAngle(leadAngle - angle) * 0.5,
        265,
        5.5,
        "enemy-red",
      );
      break;
    }
    case "sniper-shell": {
      const shotAngle = Math.atan2(enemy.sniperSightY - enemy.y, enemy.sniperSightX - enemy.x);
      enemy.sniperSightActive = false;
      fireSingleBullet(ctx, enemy, enemy.x, enemy.y, shotAngle, 520, 5.5, "enemy-red");
      break;
    }
    case "phaser-spider": {
      if (enemy.attackIndex % 2 === 1) {
        // Dimensional blink leaving flammable oil goop + purple phase ring on arrival
        ctx.spawnHazard("oil", enemy.x, enemy.y, 34, 6.0, "Rift Weaver Oil");
        ctx.emit({ type: "goop-splash", kind: "oil", x: enemy.x, y: enemy.y });
        if (findBlinkSpot(room, player.x, player.y, enemy.radius, ctx.rng, SCRATCH_POS)) {
          enemy.x = SCRATCH_POS.x;
          enemy.y = SCRATCH_POS.y;
        }
        spawnEnemyRing(ctx, enemy, enemy.x, enemy.y, 8, angle, 210, 6, "enemy-magenta");
      } else {
        // Staggered alternating geometric bullet waves
        spawnEnemySpread(ctx, enemy, enemy.x, enemy.y, angle, 6, 0.72, 235, 6, "enemy-magenta");
        spawnEnemySpread(ctx, enemy, enemy.x, enemy.y, angle, 5, 0.56, 190, 5.5, "enemy-red");
      }
      break;
    }
    case "shelleton": {
      if (enemy.attackIndex % 2 === 0) {
        // Sweeping eye-laser: dodgeRollSec = active beam duration, chargeDirX = start angle, chargeDirY = sweep dir
        enemy.dodgeRollSec = 0.85;
        enemy.chargeDirX = angle - 0.52;
        enemy.chargeDirY = 1.04 / 0.85;
      } else {
        spawnEnemySpread(ctx, enemy, enemy.x, enemy.y, angle, 7, 0.78, 235, 6, "enemy-orange");
        spawnEnemySpread(ctx, enemy, enemy.x, enemy.y, angle, 4, 0.45, 195, 5.5, "enemy-red");
      }
      break;
    }
    case "chest-mimic": {
      const pat = enemy.attackIndex % 3;
      if (pat === 0) {
        // Rapid chewing lunge + 4-bullet bite spread
        enemy.dodgeRollSec = 0.4;
        enemy.chargeDirX = Math.cos(angle);
        enemy.chargeDirY = Math.sin(angle);
        spawnEnemySpread(ctx, enemy, enemy.x, enemy.y, angle, 4, 0.42, 250, 6, "enemy-red");
      } else if (pat === 1) {
        // Dense radial burst + aimed volley
        spawnEnemyRing(ctx, enemy, enemy.x, enemy.y, 14, angle, 210, 6, "enemy-orange");
        spawnEnemySpread(ctx, enemy, enemy.x, enemy.y, angle, 5, 0.48, 260, 6, "enemy-red");
      } else {
        // Jammed center bite + outer ring
        spawnEnemySpread(
          ctx,
          enemy,
          enemy.x,
          enemy.y,
          angle,
          3,
          0.26,
          275,
          7,
          "enemy-jammed",
          MIMIC_JAMMED_OPTS,
        );
        spawnEnemyRing(ctx, enemy, enemy.x, enemy.y, 8, angle + 0.2, 195, 6, "enemy-orange");
      }
      break;
    }
    case "beadie":
      fireSingleBullet(ctx, enemy, enemy.x, enemy.y, angle, 240, 5.5, "enemy-magenta");
      break;
    case "dragun-knife": {
      if (enemy.attackIndex % 2 === 0) {
        spawnEnemySpread(ctx, enemy, enemy.x, enemy.y, angle, 5, 0.72, 220, 6, "enemy-red");
      } else {
        spawnEnemySpread(ctx, enemy, enemy.x, enemy.y, angle, 6, 0.88, 195, 6, "enemy-orange");
      }
      break;
    }
  }

  ctx.emit({ type: "enemy-fire", x: enemy.x, y: enemy.y, aimAngle: angle, enemyKind: kind });
}

function stepShelletonLaser(enemy: EnemyState, dt: number, ctx: AiCombatContext): void {
  const prevElapsed = 0.85 - enemy.dodgeRollSec;
  enemy.dodgeRollSec = Math.max(0, enemy.dodgeRollSec - dt);
  const beamAngle = enemy.chargeDirX + enemy.chargeDirY * prevElapsed;
  enemy.aimAngle = beamAngle;
  enemy.vx = 0;
  enemy.vy = 0;

  raycastRoomEndpoint(ctx.room, enemy.x, enemy.y, beamAngle, 560, SCRATCH_RAY);
  ctx.spawnBeam({
    owner: "enemy",
    sourceId: enemy.id,
    x1: enemy.x,
    y1: enemy.y,
    x2: SCRATCH_RAY.x,
    y2: SCRATCH_RAY.y,
    colorHex: enemy.jammed ? "#DC2626" : "#EF4444",
    width: 10,
    element: "laser",
  });

  const p = ctx.player;
  if (!isPlayerAirborneState(p) && p.leadSkinSec <= 0) {
    const dSq = pointToSegmentDistSq(p.x, p.y, enemy.x, enemy.y, SCRATCH_RAY.x, SCRATCH_RAY.y);
    const hitR = PLAYER_RADIUS + 6;
    if (dSq <= hitR * hitR) {
      ctx.damagePlayer?.("Bone Trooper's Eye-Laser", enemy.jammed);
    }
  }
}

function stepRubberKinBounce(enemy: EnemyState, dt: number, ctx: AiCombatContext): void {
  const p = ctx.player;
  const def = ENEMIES["rubber-kin"];
  enemy.dodgeRollSec = Math.max(0, enemy.dodgeRollSec - dt);
  const speed = def.speed * 2.35 * (enemy.jammed ? JAMMED_MOVE_SPEED_MULT : 1.0);
  enemy.vx = enemy.chargeDirX * speed;
  enemy.vy = enemy.chargeDirY * speed;
  moveEnemyInRoom(enemy, enemy.vx * dt, enemy.vy * dt, true, ctx);

  // Bounce player with strong knockback (0 direct contact damage; dangerous near pits!)
  if (!isPlayerAirborneState(p)) {
    const dx = p.x - enemy.x;
    const dy = p.y - enemy.y;
    const bounceR = enemy.radius + PLAYER_RADIUS + 6;
    const dSq = dx * dx + dy * dy;
    if (dSq < bounceR * bounceR) {
      const d = Math.sqrt(dSq) || 1;
      const nx = dx / d;
      const ny = dy / d;
      if (ctx.knockbackPlayer) {
        ctx.knockbackPlayer(nx * 54, ny * 54);
      } else {
        p.x += nx * 42;
        p.y += ny * 42;
        p.vx = nx * 280;
        p.vy = ny * 280;
      }
      // Rebound rubber kin backward
      enemy.dodgeRollSec = 0;
      enemy.attackCooldown = 1.35;
      enemy.vx = -nx * 140;
      enemy.vy = -ny * 140;
      ctx.addScreenShake?.(4);
      ctx.emit({
        type: "world-popup",
        text: "BOING!",
        x: enemy.x,
        y: enemy.y - 18,
        colorHex: "#F472B6",
      });
    }
  }
}

export function stepRegularEnemy(enemy: EnemyState, index: number, ctx: AiCombatContext): void {
  if (!enemy.alive) {
    return;
  }
  const kind = enemy.kind as EnemyKind;
  const def = ENEMIES[kind];
  const dt = ctx.dtSec;
  const room = ctx.room;
  const p = ctx.player;

  const chillMove = enemy.chillSec > 0 ? CHILL_MOVE_MULT : 1.0;
  const chillRate = enemy.chillSec > 0 ? CHILL_RATE_MULT : 1.0;
  const jammedMove = enemy.jammed ? JAMMED_MOVE_SPEED_MULT : 1.0;
  const jammedRate = enemy.jammed ? JAMMED_FIRE_RATE_MULT : 1.0;
  const moveMult = chillMove * jammedMove;
  const rateMult = chillRate * jammedRate;

  const dx = p.x - enemy.x;
  const dy = p.y - enemy.y;
  const dist = Math.hypot(dx, dy) || 1;
  const nx = dx / dist;
  const ny = dy / dist;

  // 1. Shelleton revivable skull state (must be destroyed within 4s or resurrects!)
  if (kind === "shelleton" && enemy.skullReviveSec > 0) {
    enemy.vx = 0;
    enemy.vy = 0;
    enemy.sniperSightActive = false;
    enemy.telegraphSec = 0;
    enemy.dodgeRollSec = 0;
    enemy.skullReviveSec -= dt;
    if (enemy.skullReviveSec <= 0) {
      enemy.skullReviveSec = 0;
      enemy.phase = 1;
      enemy.hp = Math.max(1, Math.round(enemy.maxHp * 0.75));
      enemy.attackCooldown = 0.85;
      spawnEnemyRing(ctx, enemy, enemy.x, enemy.y, 10, enemy.aimAngle, 190, 6, "enemy-magenta");
      ctx.emit({
        type: "world-popup",
        text: "BONE TROOPER REVIVED!",
        x: enemy.x,
        y: enemy.y - 22,
        colorHex: "#E2E8F0",
      });
    }
    return;
  }

  // 2. Passive Chancellor orbits Bullet King until provoked
  if (kind === "chancellor" && !enemy.hostile) {
    let king: EnemyState | undefined;
    for (let i = 0; i < ctx.enemies.length; i += 1) {
      const cand = ctx.enemies[i];
      if (cand && cand.alive && cand.kind === "bullet-king") {
        king = cand;
        break;
      }
    }
    if (king) {
      const orbitAngle = enemy.stateTimer * 1.4;
      const tx = king.x + Math.cos(orbitAngle) * 66;
      const ty = king.y + Math.sin(orbitAngle) * 52;
      const cdx = tx - enemy.x;
      const cdy = ty - enemy.y;
      const cdist = Math.hypot(cdx, cdy) || 1;
      enemy.vx = (cdx / cdist) * (def.speed * 0.65);
      enemy.vy = (cdy / cdist) * (def.speed * 0.65);
      moveEnemyInRoom(enemy, enemy.vx * dt, enemy.vy * dt, true, ctx);
    }
    return;
  }

  // 3. Immobile wall-planted Dragun Knife
  if (kind === "dragun-knife") {
    enemy.vx = 0;
    enemy.vy = 0;
    if (enemy.telegraphSec > 0) {
      enemy.telegraphSec -= dt * rateMult;
      if (enemy.telegraphSec <= 0) {
        enemy.telegraphSec = 0;
        enemy.telegraphDurationSec = 0;
        enemy.attackCooldown = (def.attackCooldown / jammedRate) * (0.9 + ctx.rng() * 0.2);
        fireRegularEnemyPattern(enemy, kind, ctx);
        enemy.attackIndex += 1;
      }
      return;
    }
    enemy.attackCooldown -= dt * rateMult;
    if (enemy.attackCooldown <= 0) {
      const dur = getEnemyTelegraphDuration(kind, false);
      enemy.telegraphSec = dur;
      enemy.telegraphDurationSec = dur;
    }
    return;
  }

  // 4. Active special state timers (Cultist dodge roll, Bullat/Mimic/Spent/Rubber lunge, Shelleton laser)
  if (kind === "shelleton" && enemy.dodgeRollSec > 0) {
    stepShelletonLaser(enemy, dt, ctx);
    return;
  }

  if (kind === "rubber-kin" && enemy.dodgeRollSec > 0) {
    stepRubberKinBounce(enemy, dt, ctx);
    return;
  }

  if (kind === "gun-cultist") {
    if (enemy.dodgeRollSec > 0) {
      enemy.dodgeRollSec = Math.max(0, enemy.dodgeRollSec - dt);
      enemy.vx = enemy.dodgeDirX * 260 * moveMult;
      enemy.vy = enemy.dodgeDirY * 260 * moveMult;
      moveEnemyInRoom(enemy, enemy.vx * dt, enemy.vy * dt, true, ctx);
      return;
    }
    if (enemy.stateTimer > 0.9) {
      const projs = ctx.projectiles;
      for (let i = 0; i < projs.length; i += 1) {
        const proj = projs[i];
        if (!proj || !proj.alive || proj.owner !== "player") {
          continue;
        }
        const pdx = enemy.x - proj.x;
        const pdy = enemy.y - proj.y;
        const pdSq = pdx * pdx + pdy * pdy;
        if (pdSq < 78 * 78 && pdx * proj.vx + pdy * proj.vy > 0) {
          const pSpeed = Math.hypot(proj.vx, proj.vy) || 1;
          const perpSign = ctx.rng() < 0.5 ? 1 : -1;
          enemy.dodgeDirX = (-proj.vy / pSpeed) * perpSign;
          enemy.dodgeDirY = (proj.vx / pSpeed) * perpSign;
          enemy.dodgeRollSec = 0.36;
          enemy.stateTimer = 0;
          return;
        }
      }
    }
  }

  if (
    (kind === "bullet-bat" || kind === "spent" || kind === "chest-mimic") &&
    enemy.dodgeRollSec > 0
  ) {
    enemy.dodgeRollSec = Math.max(0, enemy.dodgeRollSec - dt);
    const dashMult = kind === "bullet-bat" ? 2.4 : kind === "chest-mimic" ? 2.2 : 1.95;
    const speed = def.speed * dashMult * moveMult;
    enemy.vx = enemy.chargeDirX * speed;
    enemy.vy = enemy.chargeDirY * speed;
    moveEnemyInRoom(enemy, enemy.vx * dt, enemy.vy * dt, !isEnemyFlying(kind), ctx);
    return;
  }

  // 5. Lead Maiden armored open/close shell state machine
  if (kind === "lead-maiden") {
    // Open shell stays stationary while cycling 3 arrow bursts, then closes to resist damage
    if (!enemy.shellClosed) {
      enemy.vx = 0;
      enemy.vy = 0;
      if (enemy.telegraphSec > 0) {
        enemy.telegraphSec -= dt * rateMult;
        if (enemy.telegraphSec <= 0) {
          enemy.telegraphSec = 0;
          enemy.telegraphDurationSec = 0;
          fireRegularEnemyPattern(enemy, kind, ctx);
          enemy.attackIndex += 1;
          if (enemy.attackIndex % 3 === 0) {
            // Brief open punish window (0.75s) stored in attackCooldown before snapping shut
            enemy.attackCooldown = 0.75;
          } else {
            enemy.attackCooldown = 0.38 / jammedRate;
          }
        }
        return;
      }
      enemy.attackCooldown -= dt * rateMult;
      if (enemy.attackCooldown <= 0) {
        if (enemy.attackIndex > 0 && enemy.attackIndex % 3 === 0) {
          // Punish window finished -> close armored shell
          enemy.shellClosed = true;
          enemy.attackCooldown = (def.attackCooldown / jammedRate) * (0.85 + ctx.rng() * 0.25);
        } else {
          const dur = 0.24;
          enemy.telegraphSec = dur;
          enemy.telegraphDurationSec = dur;
        }
      }
      return;
    }
  }

  // 6. Beadie orbiting around Beholster (or hovering near player)
  if (kind === "beadie") {
    let beholster: EnemyState | undefined;
    for (let i = 0; i < ctx.enemies.length; i += 1) {
      const cand = ctx.enemies[i];
      if (cand && cand.alive && cand.kind === "beholster") {
        beholster = cand;
        break;
      }
    }
    const anchorX = beholster ? beholster.x : p.x;
    const anchorY = beholster ? beholster.y : p.y;
    const orbitR = beholster ? 86 : 135;
    const orbitAngle = enemy.stateTimer * 2.1 + enemy.id * 1.7;
    const tx = anchorX + Math.cos(orbitAngle) * orbitR;
    const ty = anchorY + Math.sin(orbitAngle) * orbitR;
    const odx = tx - enemy.x;
    const ody = ty - enemy.y;
    const odist = Math.hypot(odx, ody) || 1;
    enemy.vx = (odx / odist) * def.speed * moveMult;
    enemy.vy = (ody / odist) * def.speed * moveMult;
    moveEnemyInRoom(enemy, enemy.vx * dt, enemy.vy * dt, false, ctx);
  } else {
    // 7. Standard Flow-Field + Pairwise Separation + Strafe Steering
    const flying = isEnemyFlying(kind);
    const hasLos = checkLineOfSight(ctx, enemy.x, enemy.y, p.x, p.y);
    let moveScale = enemy.telegraphSec > 0 ? 0.32 : 1.0;
    if (kind === "sniper-shell" && enemy.telegraphSec > 0) {
      moveScale = 0.08;
    } else if (kind === "lead-maiden") {
      moveScale = 0.72;
    } else if (kind === "pinhead") {
      moveScale = enemy.telegraphSec > 0 ? 0.55 : 1.15;
    }

    let steerX = nx;
    let steerY = ny;
    if (!flying && (!hasLos || dist > def.preferredRange)) {
      if (sampleFlow(ctx, enemy.x, enemy.y, SCRATCH_FLOW)) {
        steerX = SCRATCH_FLOW.x;
        steerY = SCRATCH_FLOW.y;
      }
    }

    const strafe =
      kind === "pinhead" || kind === "spent" || kind === "rubber-kin"
        ? 0.15 * Math.sin(enemy.stateTimer * 3.0 + enemy.id)
        : Math.sin(enemy.stateTimer * 2.1 + enemy.id) * 0.55;
    let moveX = -steerY * strafe;
    let moveY = steerX * strafe;

    if (!hasLos || dist > def.preferredRange + 24) {
      moveX += steerX;
      moveY += steerY;
    } else if (dist < def.preferredRange - 36 && kind !== "pinhead" && kind !== "spent") {
      moveX -= nx * 0.75;
      moveY -= ny * 0.75;
    }

    sampleSeparation(ctx, index, SCRATCH_SEP);
    moveX += SCRATCH_SEP.x * 1.15;
    moveY += SCRATCH_SEP.y * 1.15;

    const mag = Math.hypot(moveX, moveY) || 1;
    enemy.vx = (moveX / mag) * def.speed * moveMult * moveScale;
    enemy.vy = (moveY / mag) * def.speed * moveMult * moveScale;
    moveEnemyInRoom(enemy, enemy.vx * dt, enemy.vy * dt, !flying, ctx);
  }

  // 8. Telegraph & Attack State Machine
  if (enemy.telegraphSec > 0) {
    enemy.telegraphSec -= dt * rateMult;

    // Sniper Shell live red laser sightline tracking (locks during last 0.23s before shot)
    if (kind === "sniper-shell") {
      enemy.sniperSightActive = true;
      if (enemy.telegraphSec > 0.23) {
        raycastRoomEndpoint(room, enemy.x, enemy.y, enemy.aimAngle, 920, SCRATCH_RAY);
        enemy.sniperSightX = SCRATCH_RAY.x;
        enemy.sniperSightY = SCRATCH_RAY.y;
      }
    }

    if (enemy.telegraphSec <= 0) {
      enemy.telegraphSec = 0;
      enemy.telegraphDurationSec = 0;
      enemy.attackCooldown = (def.attackCooldown / jammedRate) * (0.85 + ctx.rng() * 0.3);
      fireRegularEnemyPattern(enemy, kind, ctx);
      enemy.attackIndex += 1;
    }
    return;
  }

  // Clear stale sniper sightline when not telegraphing
  if (kind === "sniper-shell") {
    enemy.sniperSightActive = false;
  }

  // Pinhead fuse proximity trigger
  if (kind === "pinhead") {
    if (dist <= 76 || (enemy.stateTimer > 4.2 && dist <= 125)) {
      const dur = getEnemyTelegraphDuration("pinhead", false);
      enemy.telegraphSec = dur;
      enemy.telegraphDurationSec = dur;
      emitEnemyVocalForKind("pinhead", enemy.x, enemy.y, ctx);
      ctx.emit({
        type: "world-popup",
        text: "FUSE LIT!",
        x: enemy.x,
        y: enemy.y - 20,
        colorHex: "#F97316",
      });
    }
    return;
  }

  // Rubber Kin & Spent melee lunge proximity gate
  if (kind === "rubber-kin" || kind === "spent") {
    enemy.attackCooldown -= dt * rateMult;
    const triggerDist = kind === "rubber-kin" ? 155 : 115;
    if (enemy.attackCooldown <= 0 && dist <= triggerDist) {
      const dur = getEnemyTelegraphDuration(kind, false);
      enemy.telegraphSec = dur;
      enemy.telegraphDurationSec = dur;
      enemy.chargeDirX = nx;
      enemy.chargeDirY = ny;
      emitEnemyVocalForKind(kind, enemy.x, enemy.y, ctx);
    }
    return;
  }

  enemy.attackCooldown -= dt * rateMult;
  if (enemy.attackCooldown <= 0) {
    // LOS check for ranged enemies (Lead Maiden / Cubulon / Phaser Spider / Mimic can trigger around cover)
    const needsDirectLos =
      kind === "bullet-kin" ||
      kind === "red-shotgun" ||
      kind === "blue-shotgun" ||
      kind === "veteran-kin" ||
      kind === "sniper-shell" ||
      kind === "gun-cultist" ||
      kind === "shelleton";
    if (needsDirectLos && !checkLineOfSight(ctx, enemy.x, enemy.y, p.x, p.y)) {
      enemy.attackCooldown = 0.22;
      return;
    }

    if (kind === "lead-maiden") {
      enemy.shellClosed = false;
      enemy.attackIndex = 0;
    }

    const dur = getEnemyTelegraphDuration(kind, false);
    enemy.telegraphSec = dur;
    enemy.telegraphDurationSec = dur;
    enemy.chargeDirX = nx;
    enemy.chargeDirY = ny;

    if (kind === "sniper-shell") {
      enemy.sniperSightActive = true;
      raycastRoomEndpoint(room, enemy.x, enemy.y, enemy.aimAngle, 920, SCRATCH_RAY);
      enemy.sniperSightX = SCRATCH_RAY.x;
      enemy.sniperSightY = SCRATCH_RAY.y;
    }

    emitEnemyVocalForKind(kind, enemy.x, enemy.y, ctx);
  }
}
