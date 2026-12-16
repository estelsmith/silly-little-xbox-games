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
import {
  HIGHWAY_HEIGHT,
  HIGHWAY_WIDTH,
  MAX_PARTICLES,
  MAX_SKID_MARKS,
  SPEED_MPH_TO_PX_PER_SEC,
} from "../config.ts";
import type { HighwayMatchState } from "../state/matchState.ts";

const COLOR_SKID = Color.fromRGB(15, 23, 42, 0.6);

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
 * Delegates circle particles to shared CircleParticleBatch with road-scroll compensation.
 */
export class HighwayParticleBatch {
  private readonly circleBatch: CircleParticleBatch;
  private readonly skids: readonly SkidMarkSlot[];
  private nextSkidIndex = 0;
  private activeSkidCountValue = 0;

  readonly skidActor: Actor;
  readonly particleActor: Actor;

  constructor() {
    this.circleBatch = new CircleParticleBatch({
      name: "highway-particle-batch",
      width: HIGHWAY_WIDTH,
      height: HIGHWAY_HEIGHT,
      maxParticles: MAX_PARTICLES,
      z: 24,
      defaultDrag: 4.5,
      minLifetimeSec: 0.02,
    });
    this.particleActor = this.circleBatch.actor;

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
    optimizeStaticActor(this.skidActor);
    this.skidActor.graphics.localBounds = BoundingBox.fromDimension(
      HIGHWAY_WIDTH,
      HIGHWAY_HEIGHT,
      vec(0, 0),
    );
    this.skidActor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
      this.drawSkids(ctx);
    };
  }

  get activeParticles(): number {
    return this.circleBatch.activeCount;
  }

  get activeSkids(): number {
    return this.activeSkidCountValue;
  }

  attachToScene(scene: Scene): void {
    scene.add(this.skidActor);
    this.circleBatch.attachToScene(scene);
  }

  spawnParticle(options: ParticleSpawnOptions): void {
    this.circleBatch.spawnParticle(
      options.x,
      options.y,
      options.vx,
      options.vy,
      options.colorHex,
      options.radius,
      options.lifetimeSec,
      options.drag,
    );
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
    this.circleBatch.spawnBurst(x, y, count, colorHex, speed, radius, lifetimeSec);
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
    this.circleBatch.step(dtSec, roadScrollDelta * 0.25);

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
    this.circleBatch.clear();
    for (const slot of this.skids) {
      slot.active = false;
    }
    this.nextSkidIndex = 0;
    this.activeSkidCountValue = 0;
  }

  private drawSkids(ctx: ExcaliburGraphicsContext): void {
    if (this.activeSkidCountValue === 0) {
      return;
    }
    ctx.save();
    for (const slot of this.skids) {
      if (!slot.active) continue;
      slot.p0.setTo(slot.x, slot.y - slot.length * 0.5);
      slot.p1.setTo(slot.x, slot.y + slot.length * 0.5);
      ctx.opacity = Math.min(1, slot.remainingSec / 0.6);
      ctx.drawLine(slot.p0, slot.p1, COLOR_SKID, 4);
    }
    ctx.restore();
  }
}
