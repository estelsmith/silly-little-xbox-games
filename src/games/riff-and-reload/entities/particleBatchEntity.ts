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
  ARENA_HEIGHT,
  ARENA_WIDTH,
  MAX_HIT_PARTICLES,
  MAX_SHELL_CASINGS,
  SHELL_CASING_LIFETIME_SEC,
} from "../config.ts";

const COLOR_CASING_STROKE = Color.fromHex("#92400e");
const COLOR_CASING_FILL = Color.fromHex("#fbbf24");

interface ShellCasingSlot {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  angVel: number;
  remainingSec: number;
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
  private readonly circleParticles: CircleParticleBatch;
  private readonly casings: readonly ShellCasingSlot[];
  private nextCasingIndex = 0;
  private activeCasings = 0;

  readonly casingActor: Actor;
  readonly particleActor: Actor;

  constructor() {
    this.circleParticles = new CircleParticleBatch({
      name: "hit-particle-batch",
      width: ARENA_WIDTH,
      height: ARENA_HEIGHT,
      maxParticles: MAX_HIT_PARTICLES,
      z: 22,
      defaultDrag: 7.5,
      minLifetimeSec: 0.01,
    });
    this.particleActor = this.circleParticles.actor;

    this.casings = Array.from({ length: MAX_SHELL_CASINGS }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      angle: 0,
      angVel: 0,
      remainingSec: 0,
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
    optimizeStaticActor(this.casingActor, { forceOnScreen: true });
    this.casingActor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
      this.drawCasings(ctx);
    };
  }

  get activeParticleCount(): number {
    return this.circleParticles.activeCount;
  }

  get activeCasingCount(): number {
    return this.activeCasings;
  }

  attachToScene(scene: Scene): void {
    scene.add(this.casingActor);
    this.circleParticles.attachToScene(scene);
  }

  spawnHitParticle(options: HitParticleSpawnOptions): void {
    const spread = (Math.random() - 0.5) * 0.9;
    const speed = (options.speed ?? 260) * (0.65 + Math.random() * 0.7);
    const angle = options.directionAngle + spread;
    this.circleParticles.spawnParticle(
      options.x,
      options.y,
      Math.cos(angle) * speed,
      Math.sin(angle) * speed,
      options.colorHex,
      options.radius ?? 3.5,
      options.lifetimeSec ?? 0.28,
      7.5,
    );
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
  }

  step(dtSec: number): void {
    if (dtSec <= 0) {
      return;
    }

    this.circleParticles.step(dtSec);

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
    this.circleParticles.clear();
    for (const slot of this.casings) {
      slot.active = false;
    }
    this.nextCasingIndex = 0;
    this.activeCasings = 0;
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
