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
  ARENA_HEIGHT,
  ARENA_WIDTH,
  MAX_HIT_PARTICLES,
  MAX_SHELL_CASINGS,
  SHELL_CASING_LIFETIME_SEC,
} from "../config.ts";

const COLOR_CASING_STROKE = Color.fromHex("#92400e");
const COLOR_CASING_FILL = Color.fromHex("#fbbf24");
const particleColorCache = new Map<string, Color>();

function getCachedParticleColor(colorHex: string): Color {
  let color = particleColorCache.get(colorHex);
  if (!color) {
    color = Color.fromHex(colorHex);
    particleColorCache.set(colorHex, color);
  }
  return color;
}

interface HitParticleSlot {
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

interface ShellCasingSlot {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  angVel: number;
  remainingSec: number;
  drag: number;
  readonly p0: Vector;
  readonly p1: Vector;
}

export interface HitParticleSpawnOptions {
  readonly x: number;
  readonly y: number;
  readonly directionAngle: number;
  readonly colorHex: string;
  readonly speed?: number;
  readonly radius?: number;
  readonly lifetimeSec?: number;
}

/**
 * Fixed-capacity ring-buffer batch renderer for high-churn hit particles (z: 22)
 * and floor shell casings (z: 5). Zero Actor allocations, zero ECS churn, zero GC.
 */
export class ParticleBatch {
  private readonly particles: readonly HitParticleSlot[];
  private readonly casings: readonly ShellCasingSlot[];
  private nextParticleIndex = 0;
  private nextCasingIndex = 0;
  private activeParticles = 0;
  private activeCasings = 0;

  readonly casingActor: Actor;
  readonly particleActor: Actor;

  constructor() {
    const defaultColor = getCachedParticleColor("#fde047");
    this.particles = Array.from({ length: MAX_HIT_PARTICLES }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      radius: 3.5,
      remainingSec: 0,
      totalSec: 0.28,
      drag: 7.5,
      color: defaultColor,
      pos: vec(0, 0),
    }));

    this.casings = Array.from({ length: MAX_SHELL_CASINGS }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      angle: 0,
      angVel: 0,
      remainingSec: 0,
      drag: 5.2,
      p0: vec(0, 0),
      p1: vec(0, 0),
    }));

    this.casingActor = new Actor({
      name: "shell-casing-batch",
      pos: vec(0, 0),
      z: 5,
      collisionType: CollisionType.PreventCollision,
    });
    this.casingActor.graphics.localBounds = BoundingBox.fromDimension(
      ARENA_WIDTH,
      ARENA_HEIGHT,
      vec(0, 0),
    );
    this.casingActor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
      this.drawCasings(ctx);
    };

    this.particleActor = new Actor({
      name: "hit-particle-batch",
      pos: vec(0, 0),
      z: 22,
      collisionType: CollisionType.PreventCollision,
    });
    this.particleActor.graphics.localBounds = BoundingBox.fromDimension(
      ARENA_WIDTH,
      ARENA_HEIGHT,
      vec(0, 0),
    );
    this.particleActor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
      this.drawParticles(ctx);
    };
  }

  get activeParticleCount(): number {
    return this.activeParticles;
  }

  get activeCasingCount(): number {
    return this.activeCasings;
  }

  attachToScene(scene: Scene): void {
    scene.add(this.casingActor);
    scene.add(this.particleActor);
  }

  spawnHitParticle(options: HitParticleSpawnOptions): void {
    const slot = this.particles[this.nextParticleIndex];
    this.nextParticleIndex = (this.nextParticleIndex + 1) % MAX_HIT_PARTICLES;
    if (!slot) {
      return;
    }
    if (!slot.active) {
      slot.active = true;
      this.activeParticles += 1;
    }
    const spread = (Math.random() - 0.5) * 0.9;
    const speed = (options.speed ?? 260) * (0.65 + Math.random() * 0.7);
    const angle = options.directionAngle + spread;
    const lifetime = Math.max(0.01, options.lifetimeSec ?? 0.28);

    slot.x = options.x;
    slot.y = options.y;
    slot.vx = Math.cos(angle) * speed;
    slot.vy = Math.sin(angle) * speed;
    slot.radius = options.radius ?? 3.5;
    slot.remainingSec = lifetime;
    slot.totalSec = lifetime;
    slot.drag = 7.5;
    slot.color = getCachedParticleColor(options.colorHex);
  }

  spawnShellCasing(x: number, y: number, aimAngle: number): void {
    const slot = this.casings[this.nextCasingIndex];
    this.nextCasingIndex = (this.nextCasingIndex + 1) % MAX_SHELL_CASINGS;
    if (!slot) {
      return;
    }
    if (!slot.active) {
      slot.active = true;
      this.activeCasings += 1;
    }
    const ejectAngle = aimAngle + Math.PI / 2 + (Math.random() - 0.5) * 0.7;
    const ejectSpeed = 95 + Math.random() * 85;

    slot.x = x;
    slot.y = y;
    slot.vx = Math.cos(ejectAngle) * ejectSpeed;
    slot.vy = Math.sin(ejectAngle) * ejectSpeed;
    slot.angle = ejectAngle;
    slot.angVel = (Math.random() - 0.5) * 18;
    slot.remainingSec = SHELL_CASING_LIFETIME_SEC;
    slot.drag = 5.2;
  }

  step(dtSec: number): void {
    if (dtSec <= 0) {
      return;
    }

    if (this.activeParticles > 0) {
      const particleDamping = Math.exp(-7.5 * dtSec);
      for (const slot of this.particles) {
        if (!slot.active) continue;
        slot.remainingSec -= dtSec;
        if (slot.remainingSec <= 0) {
          slot.active = false;
          this.activeParticles -= 1;
          continue;
        }
        slot.x += slot.vx * dtSec;
        slot.y += slot.vy * dtSec;
        slot.vx *= particleDamping;
        slot.vy *= particleDamping;
      }
    }

    if (this.activeCasings > 0) {
      const casingDamping = Math.exp(-5.2 * dtSec);
      for (const slot of this.casings) {
        if (!slot.active) continue;
        slot.remainingSec -= dtSec;
        if (slot.remainingSec <= 0) {
          slot.active = false;
          this.activeCasings -= 1;
          continue;
        }
        slot.x += slot.vx * dtSec;
        slot.y += slot.vy * dtSec;
        slot.angle += slot.angVel * dtSec;
        slot.vx *= casingDamping;
        slot.vy *= casingDamping;
        slot.angVel *= casingDamping;
      }
    }
  }

  clear(): void {
    for (const slot of this.particles) {
      slot.active = false;
    }
    for (const slot of this.casings) {
      slot.active = false;
    }
    this.nextParticleIndex = 0;
    this.nextCasingIndex = 0;
    this.activeParticles = 0;
    this.activeCasings = 0;
  }

  private drawParticles(ctx: ExcaliburGraphicsContext): void {
    if (this.activeParticles === 0) {
      return;
    }
    ctx.save();
    for (const slot of this.particles) {
      if (!slot.active) continue;
      slot.pos.setTo(slot.x, slot.y);
      ctx.opacity = Math.max(0, slot.remainingSec / slot.totalSec);
      ctx.drawCircle(slot.pos, slot.radius, slot.color);
    }
    ctx.restore();
  }

  private drawCasings(ctx: ExcaliburGraphicsContext): void {
    if (this.activeCasings === 0) {
      return;
    }
    ctx.save();
    for (const slot of this.casings) {
      if (!slot.active) continue;
      const dx = Math.cos(slot.angle) * 3;
      const dy = Math.sin(slot.angle) * 3;
      slot.p0.setTo(slot.x - dx, slot.y - dy);
      slot.p1.setTo(slot.x + dx, slot.y + dy);
      const opacity = slot.remainingSec < 1.5 ? Math.max(0, slot.remainingSec / 1.5) : 1;
      ctx.opacity = opacity;
      ctx.drawLine(slot.p0, slot.p1, COLOR_CASING_STROKE, 4.5);
      ctx.drawLine(slot.p0, slot.p1, COLOR_CASING_FILL, 2.5);
    }
    ctx.restore();
  }
}
