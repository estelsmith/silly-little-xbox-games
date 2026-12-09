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
import { CROSSING_HEIGHT, CROSSING_WIDTH, MAX_PARTICLES, MAX_RIPPLES } from "../config.ts";

const COLOR_TRANSPARENT = Color.Transparent;
const colorCache = new Map<string, Color>();

function getColor(hex: string): Color {
  let c = colorCache.get(hex);
  if (!c) {
    c = Color.fromHex(hex);
    colorCache.set(hex, c);
  }
  return c;
}

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  remainingSec: number;
  totalSec: number;
  color: Color;
  readonly pos: Vector;
}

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
 * Zero per-frame allocations and distinct pre-allocated Vectors per slot.
 */
export class CrossingParticleBatch {
  private readonly particles: readonly ParticleSlot[];
  private readonly ripples: readonly RippleSlot[];
  private nextParticleIndex = 0;
  private nextRippleIndex = 0;
  private activeParticleCount = 0;
  private activeRippleCount = 0;

  readonly rippleActor: Actor;
  readonly particleActor: Actor;

  constructor() {
    const defaultColor = getColor("#fde047");
    this.particles = Array.from({ length: MAX_PARTICLES }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      radius: 4,
      remainingSec: 0,
      totalSec: 0.4,
      color: defaultColor,
      pos: vec(0, 0),
    }));

    this.ripples = Array.from({ length: MAX_RIPPLES }, () => ({
      active: false,
      x: 0,
      y: 0,
      startRadius: 8,
      endRadius: 34,
      remainingSec: 0,
      totalSec: 0.45,
      color: getColor("#bae6fd"),
      pos: vec(0, 0),
    }));

    this.rippleActor = new Actor({
      name: "hoppers-ripple-batch",
      pos: vec(0, 0),
      z: 8,
      collisionType: CollisionType.PreventCollision,
    });
    this.rippleActor.graphics.localBounds = BoundingBox.fromDimension(
      CROSSING_WIDTH,
      CROSSING_HEIGHT,
      vec(0, 0),
    );
    this.rippleActor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
      this.drawRipples(ctx);
    };

    this.particleActor = new Actor({
      name: "hoppers-particle-batch",
      pos: vec(0, 0),
      z: 28,
      collisionType: CollisionType.PreventCollision,
    });
    this.particleActor.graphics.localBounds = BoundingBox.fromDimension(
      CROSSING_WIDTH,
      CROSSING_HEIGHT,
      vec(0, 0),
    );
    this.particleActor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
      this.drawParticles(ctx);
    };
  }

  get activeParticles(): number {
    return this.activeParticleCount;
  }

  get activeRipples(): number {
    return this.activeRippleCount;
  }

  attachToScene(scene: Scene): void {
    scene.add(this.rippleActor);
    scene.add(this.particleActor);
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
    const color = getColor(colorHex);
    for (let i = 0; i < count; i += 1) {
      const slot = this.particles[this.nextParticleIndex];
      this.nextParticleIndex = (this.nextParticleIndex + 1) % MAX_PARTICLES;
      if (!slot) continue;
      if (!slot.active) {
        slot.active = true;
        this.activeParticleCount += 1;
      }
      const angle = (Math.PI * 2 * i) / Math.max(1, count) + (Math.random() - 0.5) * 0.45;
      const spd = speed * (0.45 + Math.random() * 0.75);
      const life = Math.max(0.05, lifetimeSec * (0.75 + Math.random() * 0.5));
      slot.x = x;
      slot.y = y;
      slot.vx = Math.cos(angle) * spd;
      slot.vy = Math.sin(angle) * spd;
      slot.radius = radius * (0.7 + Math.random() * 0.55);
      slot.remainingSec = life;
      slot.totalSec = life;
      slot.color = color;
    }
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
    slot.color = getColor(colorHex);
  }

  step(dtSec: number): void {
    if (dtSec <= 0) {
      return;
    }
    const damping = Math.exp(-4.5 * dtSec);
    if (this.activeParticleCount > 0) {
      for (const slot of this.particles) {
        if (!slot.active) continue;
        slot.remainingSec -= dtSec;
        if (slot.remainingSec <= 0) {
          slot.active = false;
          this.activeParticleCount -= 1;
          continue;
        }
        slot.x += slot.vx * dtSec;
        slot.y += slot.vy * dtSec;
        slot.vx *= damping;
        slot.vy *= damping;
      }
    }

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
    for (const slot of this.particles) {
      slot.active = false;
    }
    for (const slot of this.ripples) {
      slot.active = false;
    }
    this.nextParticleIndex = 0;
    this.nextRippleIndex = 0;
    this.activeParticleCount = 0;
    this.activeRippleCount = 0;
  }

  private drawParticles(ctx: ExcaliburGraphicsContext): void {
    if (this.activeParticleCount === 0) return;
    ctx.save();
    for (const slot of this.particles) {
      if (!slot.active) continue;
      slot.pos.setTo(slot.x, slot.y);
      ctx.opacity = Math.max(0, slot.remainingSec / slot.totalSec);
      ctx.drawCircle(slot.pos, slot.radius, slot.color);
    }
    ctx.restore();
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
