import { type Actor, BoundingBox, type ExcaliburGraphicsContext } from "excalibur";
import { nextLcgState, randomFromLcg } from "../../../shared/gameMath.ts";
import { VecPool } from "../../../shared/vecPool.ts";
import type { InkName } from "../art/palette.ts";
import { createDrawnActor, paint, type SpriteHost } from "./entityPools.ts";

interface Scrap {
  leftSec: number;
  totalSec: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  /** Paper turns over as it falls; drops do not. */
  flutter: number;
  gravity: number;
  ink: InkName;
}

const PAPER_GRAVITY = 420;
const DROP_GRAVITY = 1000;
const PAPER_DRAG = 2.2;

/** Torn paper, splinters and drops: one entity, a fixed number of rectangles, oldest replaced. */
export class ScrapBatch {
  readonly actor: Actor;
  readonly capacity: number;
  private readonly scraps: readonly Scrap[];
  private readonly corners: VecPool;
  private cursor = 0;
  /** Its own generator: drawing must never touch the simulation's. */
  private seed = 0x2f6e2b1;

  constructor(host: SpriteHost, capacity: number, z: number) {
    this.capacity = capacity;
    this.corners = new VecPool(capacity);
    this.scraps = Array.from({ length: capacity }, () => ({
      leftSec: 0,
      totalSec: 1,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      size: 0,
      flutter: 0,
      gravity: 0,
      ink: "cream" as const,
    }));
    this.actor = createDrawnActor(
      host,
      "scraps",
      z,
      new BoundingBox(-200, -200, 1480, 920),
      (ctx) => {
        this.draw(ctx);
      },
    );
  }

  get active(): number {
    let count = 0;
    for (const scrap of this.scraps) {
      count += scrap.leftSec > 0 ? 1 : 0;
    }
    return count;
  }

  /** Bits of paper in the given inks, thrown outwards and up. */
  paper(x: number, y: number, count: number, inks: readonly InkName[], speed = 190): void {
    for (let i = 0; i < count; i += 1) {
      const angle = this.random() * Math.PI * 2;
      const push = speed * (0.35 + this.random() * 0.75);
      this.add(
        x,
        y,
        Math.cos(angle) * push,
        Math.sin(angle) * push - speed * 0.6,
        5 + this.random() * 6,
        6 + this.random() * 9,
        PAPER_GRAVITY,
        0.5 + this.random() * 0.45,
        inks[i % inks.length] ?? "cream",
      );
    }
  }

  /** A crown of drops. */
  water(x: number, y: number, count: number, ink: InkName, speed = 300): void {
    for (let i = 0; i < count; i += 1) {
      const side = (i + 0.5) / count - 0.5;
      this.add(
        x + side * 26,
        y,
        side * speed * 0.9,
        -speed * (0.65 + this.random() * 0.6) * (1 - Math.abs(side) * 0.7),
        5 + this.random() * 5,
        0,
        DROP_GRAVITY,
        0.45 + this.random() * 0.25,
        ink,
      );
    }
  }

  /** Slides everything sideways with a scrolling scene. */
  shift(dx: number): void {
    if (dx !== 0) {
      for (const scrap of this.scraps) {
        scrap.x += dx;
      }
    }
  }

  step(dtSec: number): void {
    if (dtSec <= 0) {
      return;
    }
    const drag = Math.exp(-PAPER_DRAG * dtSec);
    for (const scrap of this.scraps) {
      if (scrap.leftSec <= 0) {
        continue;
      }
      scrap.leftSec -= dtSec;
      scrap.vy += scrap.gravity * dtSec;
      if (scrap.flutter > 0) {
        scrap.vx *= drag;
        scrap.vy *= drag;
      }
      scrap.x += scrap.vx * dtSec;
      scrap.y += scrap.vy * dtSec;
    }
  }

  clear(): void {
    for (const scrap of this.scraps) {
      scrap.leftSec = 0;
    }
    this.cursor = 0;
  }

  private add(
    x: number,
    y: number,
    vx: number,
    vy: number,
    size: number,
    flutter: number,
    gravity: number,
    seconds: number,
    ink: InkName,
  ): void {
    const scrap = this.scraps[this.cursor];
    this.cursor = (this.cursor + 1) % this.capacity;
    if (scrap) {
      Object.assign(scrap, { x, y, vx, vy, size, flutter, gravity, ink });
      scrap.leftSec = seconds;
      scrap.totalSec = seconds;
    }
  }

  private random(): number {
    this.seed = nextLcgState(this.seed);
    return randomFromLcg(this.seed);
  }

  private draw(ctx: ExcaliburGraphicsContext): void {
    this.corners.reset();
    ctx.save();
    for (const scrap of this.scraps) {
      if (scrap.leftSec <= 0) {
        continue;
      }
      const { size, flutter } = scrap;
      const age = scrap.totalSec - scrap.leftSec;
      const w = flutter > 0 ? size * (0.25 + 0.75 * Math.abs(Math.cos(age * flutter))) : size * 0.7;
      const h = flutter > 0 ? size * 0.8 : size;
      ctx.opacity = Math.min(1, (scrap.leftSec / scrap.totalSec) * 3);
      ctx.drawRectangle(
        this.corners.next(scrap.x - w / 2, scrap.y - h / 2),
        w,
        h,
        paint(scrap.ink),
      );
    }
    ctx.restore();
  }
}
