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
import {
  HIGHWAY_HEIGHT,
  HIGHWAY_WIDTH,
  MAX_PARTICLES,
  MAX_SKID_MARKS,
  SPEED_MPH_TO_PX_PER_SEC,
} from "../config.ts";
import type { HighwayMatchState } from "../state/matchState.ts";

const COLOR_SKID = Color.fromRGB(15, 23, 42, 0.6);
const colorCache = new Map<string, Color>();

function getParticleColor(hex: string): Color {
  let color = colorCache.get(hex);
  if (!color) {
    color = Color.fromHex(hex);
    colorCache.set(hex, color);
  }
  return color;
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
  drag: number;
  color: Color;
  readonly pos: Vector;
}

interface SkidMarkSlot {
  active: boolean;
  x: number;
  y: number;
  length: number;
  remainingSec: number;
  readonly p0: Vector;
  readonly p1: Vector;
}

export interface ParticleSpawnOptions {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly colorHex: string;
  readonly radius?: number;
  readonly lifetimeSec?: number;
  readonly drag?: number;
}

/**
 * Fixed-capacity ring-buffer particle & tire-skid batch renderer for Highway Interceptor.
 * Zero per-frame Actor allocations, zero ECS churn, distinct pre-allocated Vectors.
 */
export class HighwayParticleBatch {
  private readonly particles: readonly ParticleSlot[];
  private readonly skids: readonly SkidMarkSlot[];
  private nextParticleIndex = 0;
  private nextSkidIndex = 0;
  private activeParticleCountValue = 0;
  private activeSkidCountValue = 0;

  readonly skidActor: Actor;
  readonly particleActor: Actor;

  constructor() {
    const defaultColor = getParticleColor("#fde047");
    this.particles = Array.from({ length: MAX_PARTICLES }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      radius: 3.5,
      remainingSec: 0,
      totalSec: 0.3,
      drag: 4,
      color: defaultColor,
      pos: vec(0, 0),
    }));

    this.skids = Array.from({ length: MAX_SKID_MARKS }, () => ({
      active: false,
      x: 0,
      y: 0,
      length: 18,
      remainingSec: 0,
      p0: vec(0, 0),
      p1: vec(0, 0),
    }));

    this.skidActor = new Actor({
      name: "highway-skid-batch",
      pos: vec(0, 0),
      z: 3,
      collisionType: CollisionType.PreventCollision,
    });
    this.skidActor.graphics.localBounds = BoundingBox.fromDimension(
      HIGHWAY_WIDTH,
      HIGHWAY_HEIGHT,
      vec(0, 0),
    );
    this.skidActor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
      this.drawSkids(ctx);
    };

    this.particleActor = new Actor({
      name: "highway-particle-batch",
      pos: vec(0, 0),
      z: 24,
      collisionType: CollisionType.PreventCollision,
    });
    this.particleActor.graphics.localBounds = BoundingBox.fromDimension(
      HIGHWAY_WIDTH,
      HIGHWAY_HEIGHT,
      vec(0, 0),
    );
    this.particleActor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
      this.drawParticles(ctx);
    };
  }

  get activeParticles(): number {
    return this.activeParticleCountValue;
  }

  get activeSkids(): number {
    return this.activeSkidCountValue;
  }

  attachToScene(scene: Scene): void {
    scene.add(this.skidActor);
    scene.add(this.particleActor);
  }

  spawnParticle(options: ParticleSpawnOptions): void {
    const slot = this.particles[this.nextParticleIndex];
    this.nextParticleIndex = (this.nextParticleIndex + 1) % MAX_PARTICLES;
    if (!slot) {
      return;
    }
    if (!slot.active) {
      slot.active = true;
      this.activeParticleCountValue += 1;
    }
    const life = Math.max(0.02, options.lifetimeSec ?? 0.32);
    slot.x = options.x;
    slot.y = options.y;
    slot.vx = options.vx;
    slot.vy = options.vy;
    slot.radius = options.radius ?? 3.5;
    slot.remainingSec = life;
    slot.totalSec = life;
    slot.drag = options.drag ?? 4.5;
    slot.color = getParticleColor(options.colorHex);
  }

  spawnBurst(
    x: number,
    y: number,
    count: number,
    colorHex: string,
    speed = 240,
    radius = 4,
    lifetimeSec = 0.36,
  ): void {
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / Math.max(1, count) + (Math.random() - 0.5) * 0.5;
      const spd = speed * (0.5 + Math.random() * 0.75);
      this.spawnParticle({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        colorHex,
        radius: radius * (0.7 + Math.random() * 0.6),
        lifetimeSec: lifetimeSec * (0.75 + Math.random() * 0.5),
      });
    }
  }

  spawnSkidMark(x: number, y: number, length = 22): void {
    const slot = this.skids[this.nextSkidIndex];
    this.nextSkidIndex = (this.nextSkidIndex + 1) % MAX_SKID_MARKS;
    if (!slot) {
      return;
    }
    if (!slot.active) {
      slot.active = true;
      this.activeSkidCountValue += 1;
    }
    slot.x = x;
    slot.y = y;
    slot.length = length;
    slot.remainingSec = 1.6;
  }

  step(dtSec: number, state: HighwayMatchState): void {
    if (dtSec <= 0) {
      return;
    }
    const roadScrollDelta = state.speedMph * SPEED_MPH_TO_PX_PER_SEC * dtSec;

    if (this.activeParticleCountValue > 0) {
      for (const slot of this.particles) {
        if (!slot.active) continue;
        slot.remainingSec -= dtSec;
        if (slot.remainingSec <= 0) {
          slot.active = false;
          this.activeParticleCountValue -= 1;
          continue;
        }
        slot.x += slot.vx * dtSec;
        slot.y += slot.vy * dtSec + roadScrollDelta * 0.25;
        const damping = Math.exp(-slot.drag * dtSec);
        slot.vx *= damping;
        slot.vy *= damping;
      }
    }

    if (this.activeSkidCountValue > 0) {
      for (const slot of this.skids) {
        if (!slot.active) continue;
        slot.remainingSec -= dtSec;
        slot.y += roadScrollDelta;
        if (slot.remainingSec <= 0 || slot.y > HIGHWAY_HEIGHT + 60) {
          slot.active = false;
          this.activeSkidCountValue -= 1;
        }
      }
    }
  }

  clear(): void {
    for (const slot of this.particles) {
      slot.active = false;
    }
    for (const slot of this.skids) {
      slot.active = false;
    }
    this.nextParticleIndex = 0;
    this.nextSkidIndex = 0;
    this.activeParticleCountValue = 0;
    this.activeSkidCountValue = 0;
  }

  private drawParticles(ctx: ExcaliburGraphicsContext): void {
    if (this.activeParticleCountValue === 0) {
      return;
    }
    for (const slot of this.particles) {
      if (!slot.active) continue;
      slot.pos.setTo(slot.x, slot.y);
      ctx.save();
      ctx.opacity = Math.max(0, slot.remainingSec / slot.totalSec);
      ctx.drawCircle(slot.pos, slot.radius, slot.color);
      ctx.restore();
    }
  }

  private drawSkids(ctx: ExcaliburGraphicsContext): void {
    if (this.activeSkidCountValue === 0) {
      return;
    }
    for (const slot of this.skids) {
      if (!slot.active) continue;
      slot.p0.setTo(slot.x, slot.y - slot.length * 0.5);
      slot.p1.setTo(slot.x, slot.y + slot.length * 0.5);
      ctx.save();
      ctx.opacity = Math.min(1, slot.remainingSec / 0.6);
      ctx.drawLine(slot.p0, slot.p1, COLOR_SKID, 4);
      ctx.restore();
    }
  }
}
