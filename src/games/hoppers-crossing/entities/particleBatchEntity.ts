import {
  Actor,
  BoundingBox,
  CollisionType,
  Color,
  vec,
  type ExcaliburGraphicsContext,
  type Scene,
  type Vector,
} from "excalibur";
import { CircleParticleBatch } from "../../../shared/particleBatch.ts";
import { optimizeStaticActor } from "../../../shared/poolable.ts";
import { getCachedColor } from "../../../shared/ui.ts";
import { CROSSING_HEIGHT, CROSSING_WIDTH, MAX_PARTICLES, MAX_RIPPLES } from "../config.ts";

const COLOR_TRANSPARENT = Color.Transparent;

interface RippleSlot {
  active: boolean;
  x: number;
  y: number;
  startRadius: number;
  endRadius: number;
  remainingSec: number;
  totalSec: number;
  color: Color;
  readonly pos: Vector;
}

/**
 * Fixed-capacity ring-buffer particle & water ripple renderer for Hopper's Crossing.
 * Delegates circle particles to shared CircleParticleBatch and keeps expanding ring ripples.
 */
export class CrossingParticleBatch {
  private readonly circleBatch: CircleParticleBatch;
  private readonly ripples: readonly RippleSlot[];
  private nextRippleIndex = 0;
  private activeRippleCount = 0;

  readonly rippleActor: Actor;
  readonly particleActor: Actor;

  constructor() {
    this.circleBatch = new CircleParticleBatch({
      name: "hoppers-particle-batch",
      width: CROSSING_WIDTH,
      height: CROSSING_HEIGHT,
      maxParticles: MAX_PARTICLES,
      z: 28,
      defaultDrag: 4.5,
      minLifetimeSec: 0.05,
    });
    this.particleActor = this.circleBatch.actor;

    this.ripples = Array.from({ length: MAX_RIPPLES }, () => ({
      active: false,
      x: 0,
      y: 0,
      startRadius: 8,
      endRadius: 34,
      remainingSec: 0,
      totalSec: 0.45,
      color: getCachedColor("#bae6fd"),
      pos: vec(0, 0),
    }));

    this.rippleActor = new Actor({
      name: "hoppers-ripple-batch",
      pos: vec(0, 0),
      z: 8,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(this.rippleActor);
    this.rippleActor.graphics.localBounds = BoundingBox.fromDimension(
      CROSSING_WIDTH,
      CROSSING_HEIGHT,
      vec(0, 0),
    );
    this.rippleActor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
      this.drawRipples(ctx);
    };
  }

  get activeParticles(): number {
    return this.circleBatch.activeCount;
  }

  get activeRipples(): number {
    return this.activeRippleCount;
  }

  attachToScene(scene: Scene): void {
    scene.add(this.rippleActor);
    this.circleBatch.attachToScene(scene);
  }

  spawnSplash(x: number, y: number): void {
    this.spawnRipple(x, y, 8, 36, "#e0f2fe", 0.5);
    this.spawnRipple(x, y, 4, 24, "#38bdf8", 0.36);
    this.spawnBurst(x, y, 14, "#bae6fd", 160, 4, 0.44);
    this.spawnBurst(x, y, 8, "#38bdf8", 110, 3.2, 0.38);
  }

  spawnSplat(x: number, y: number): void {
    this.spawnRipple(x, y, 6, 30, "#f87171", 0.32);
    this.spawnBurst(x, y, 14, "#ef4444", 190, 4.5, 0.42);
    this.spawnBurst(x, y, 10, "#fde047", 140, 3.5, 0.34);
  }

  spawnScoreSparkle(x: number, y: number, colorHex = "#fde047"): void {
    this.spawnRipple(x, y, 10, 34, colorHex, 0.42);
    this.spawnBurst(x, y, 14, colorHex, 155, 3.8, 0.48);
  }

  spawnBurst(
    x: number,
    y: number,
    count: number,
    colorHex: string,
    speed = 160,
    radius = 4,
    lifetimeSec = 0.4,
  ): void {
    this.circleBatch.spawnBurst(x, y, count, colorHex, speed, radius, lifetimeSec, 0.45);
  }

  spawnRipple(
    x: number,
    y: number,
    startRadius: number,
    endRadius: number,
    colorHex: string,
    lifetimeSec = 0.45,
  ): void {
    const slot = this.ripples[this.nextRippleIndex];
    this.nextRippleIndex = (this.nextRippleIndex + 1) % MAX_RIPPLES;
    if (!slot) return;
    if (!slot.active) {
      slot.active = true;
      this.activeRippleCount += 1;
    }
    slot.x = x;
    slot.y = y;
    slot.startRadius = startRadius;
    slot.endRadius = endRadius;
    slot.remainingSec = Math.max(0.05, lifetimeSec);
    slot.totalSec = slot.remainingSec;
    slot.color = getCachedColor(colorHex);
  }

  step(dtSec: number): void {
    if (dtSec <= 0) {
      return;
    }
    this.circleBatch.step(dtSec, 0);

    if (this.activeRippleCount > 0) {
      for (const slot of this.ripples) {
        if (!slot.active) continue;
        slot.remainingSec -= dtSec;
        if (slot.remainingSec <= 0) {
          slot.active = false;
          this.activeRippleCount -= 1;
        }
      }
    }
  }

  clear(): void {
    this.circleBatch.clear();
    for (const slot of this.ripples) {
      slot.active = false;
    }
    this.nextRippleIndex = 0;
    this.activeRippleCount = 0;
  }

  private drawRipples(ctx: ExcaliburGraphicsContext): void {
    if (this.activeRippleCount === 0) return;
    ctx.save();
    for (const slot of this.ripples) {
      if (!slot.active) continue;
      const t = 1 - Math.max(0, slot.remainingSec / slot.totalSec);
      const radius = slot.startRadius + (slot.endRadius - slot.startRadius) * t;
      slot.pos.setTo(slot.x, slot.y);
      ctx.opacity = Math.max(0, (1 - t) * 0.72);
      ctx.drawCircle(slot.pos, radius, COLOR_TRANSPARENT, slot.color, 3);
    }
    ctx.restore();
  }
}
