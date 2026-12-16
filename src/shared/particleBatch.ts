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
import { optimizeStaticActor } from "./poolable.ts";
import { getCachedColor } from "./ui.ts";

export interface CircleParticleSlot {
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

export interface CircleParticleBatchOptions {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly maxParticles: number;
  readonly z: number;
  readonly defaultDrag: number;
  readonly minLifetimeSec?: number;
}

/**
 * Fixed-capacity ring-buffer circle particle renderer shared across 2D Excalibur
 * games. Allocates zero per-frame objects and hoists `ctx.save()`/`restore()`
 * and `Math.exp()` damping outside particle loops.
 */
export class CircleParticleBatch {
  readonly slots: readonly CircleParticleSlot[];
  readonly actor: Actor;
  private readonly maxParticles: number;
  private readonly defaultDrag: number;
  private readonly minLifetimeSec: number;
  private nextIndex = 0;
  private activeSlotCount = 0;

  constructor(options: CircleParticleBatchOptions) {
    this.maxParticles = Math.max(1, options.maxParticles);
    this.defaultDrag = options.defaultDrag;
    this.minLifetimeSec = options.minLifetimeSec ?? 0.02;

    const defaultColor = getCachedColor("#fde047");
    this.slots = Array.from({ length: this.maxParticles }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      radius: 3.5,
      remainingSec: 0,
      totalSec: 0.32,
      drag: this.defaultDrag,
      color: defaultColor,
      pos: vec(0, 0),
    }));

    this.actor = new Actor({
      name: options.name,
      pos: vec(0, 0),
      z: options.z,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(this.actor);
    this.actor.graphics.localBounds = BoundingBox.fromDimension(
      options.width,
      options.height,
      vec(0, 0),
    );
    this.actor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
      this.draw(ctx);
    };
  }

  get activeCount(): number {
    return this.activeSlotCount;
  }

  attachToScene(scene: Scene): void {
    scene.add(this.actor);
  }

  spawnParticle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    colorHex: string,
    radius = 3.5,
    lifetimeSec = 0.32,
    drag = this.defaultDrag,
  ): void {
    this.writeSlot(
      x,
      y,
      vx,
      vy,
      getCachedColor(colorHex),
      radius,
      Math.max(this.minLifetimeSec, lifetimeSec),
      drag,
    );
  }

  spawnBurst(
    x: number,
    y: number,
    count: number,
    colorHex: string,
    speed = 200,
    radius = 4,
    lifetimeSec = 0.38,
    spreadJitter = 0.5,
  ): void {
    const color = getCachedColor(colorHex);
    const divisor = Math.max(1, count);
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / divisor + (Math.random() - 0.5) * spreadJitter;
      const spd = speed * (0.5 + Math.random() * 0.75);
      const life = Math.max(this.minLifetimeSec, lifetimeSec * (0.75 + Math.random() * 0.5));
      this.writeSlot(
        x,
        y,
        Math.cos(angle) * spd,
        Math.sin(angle) * spd,
        color,
        radius * (0.7 + Math.random() * 0.6),
        life,
        this.defaultDrag,
      );
    }
  }

  step(dtSec: number, scrollDeltaY = 0): void {
    if (dtSec <= 0 || this.activeSlotCount === 0) {
      return;
    }
    const defaultDamping = Math.exp(-this.defaultDrag * dtSec);
    for (const slot of this.slots) {
      if (!slot.active) {
        continue;
      }
      slot.remainingSec -= dtSec;
      if (slot.remainingSec <= 0) {
        slot.active = false;
        this.activeSlotCount -= 1;
        continue;
      }
      slot.x += slot.vx * dtSec;
      slot.y += slot.vy * dtSec + scrollDeltaY;
      const damping =
        slot.drag === this.defaultDrag ? defaultDamping : Math.exp(-slot.drag * dtSec);
      slot.vx *= damping;
      slot.vy *= damping;
    }
  }

  clear(): void {
    for (const slot of this.slots) {
      slot.active = false;
    }
    this.nextIndex = 0;
    this.activeSlotCount = 0;
  }

  private writeSlot(
    x: number,
    y: number,
    vx: number,
    vy: number,
    color: Color,
    radius: number,
    lifetimeSec: number,
    drag: number,
  ): void {
    const slot = this.slots[this.nextIndex];
    this.nextIndex = (this.nextIndex + 1) % this.maxParticles;
    if (!slot) {
      return;
    }
    if (!slot.active) {
      slot.active = true;
      this.activeSlotCount += 1;
    }
    slot.x = x;
    slot.y = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.color = color;
    slot.radius = radius;
    slot.remainingSec = lifetimeSec;
    slot.totalSec = lifetimeSec;
    slot.drag = drag;
  }

  private draw(ctx: ExcaliburGraphicsContext): void {
    if (this.activeSlotCount === 0) {
      return;
    }
    ctx.save();
    for (const slot of this.slots) {
      if (!slot.active) {
        continue;
      }
      slot.pos.setTo(slot.x, slot.y);
      ctx.opacity = Math.max(0, slot.remainingSec / slot.totalSec);
      ctx.drawCircle(slot.pos, slot.radius, slot.color);
    }
    ctx.restore();
  }
}
