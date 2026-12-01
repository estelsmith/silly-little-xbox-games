import { Actor, System, SystemType, type Query, type World } from "excalibur";
import { HitParticleComponent } from "../components/hitParticleComponent.ts";
import { ProjectileComponent } from "../components/projectileComponent.ts";
import { ShellCasingComponent } from "../components/shellCasingComponent.ts";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  MAX_HIT_PARTICLES,
  MAX_SHELL_CASINGS,
} from "../config.ts";
import type { MatchState } from "../state/matchState.ts";

export class LifetimeSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly projectileQuery: Query<typeof ProjectileComponent>;
  private readonly casingQuery: Query<typeof ShellCasingComponent>;
  private readonly particleQuery: Query<typeof HitParticleComponent>;

  constructor(
    world: World,
    private readonly state: MatchState,
  ) {
    super();
    this.projectileQuery = world.query([ProjectileComponent]);
    this.casingQuery = world.query([ShellCasingComponent]);
    this.particleQuery = world.query([HitParticleComponent]);
  }

  override onUpdate(elapsedMs: number): void {
    if (this.state.isPaused || this.state.isGameOver) {
      return;
    }

    const dtSec = elapsedMs / 1000;

    // 1. Projectiles: TTL + out-of-bounds cleanup
    for (const entity of this.projectileQuery.entities) {
      if (!(entity instanceof Actor)) {
        continue;
      }
      const bullet = entity;
      const proj = entity.get(ProjectileComponent);
      proj.remainingLifetimeSec -= dtSec;
      if (
        proj.remainingLifetimeSec <= 0 ||
        bullet.pos.x < -30 ||
        bullet.pos.x > ARENA_WIDTH + 30 ||
        bullet.pos.y < -30 ||
        bullet.pos.y > ARENA_HEIGHT + 30
      ) {
        bullet.kill();
      }
    }

    // 2. Shell casings: settle on floor, cap total count, fade out
    const casings = this.casingQuery.entities;
    const excessCasings = casings.length - MAX_SHELL_CASINGS;
    for (let i = 0; i < excessCasings; i += 1) {
      casings[i]?.kill();
    }

    for (const entity of casings) {
      if (!(entity instanceof Actor) || entity.isKilled) {
        continue;
      }
      const casing = entity;
      const comp = entity.get(ShellCasingComponent);
      comp.remainingLifetimeSec -= dtSec;

      const damping = Math.max(0, 1 - comp.drag * dtSec);
      casing.vel = casing.vel.scale(damping);
      casing.angularVelocity *= damping;

      if (comp.remainingLifetimeSec < 1.5) {
        casing.graphics.opacity = Math.max(0, comp.remainingLifetimeSec / 1.5);
      }

      if (comp.remainingLifetimeSec <= 0) {
        casing.kill();
      }
    }

    // 3. Directional hit particles (capped to avoid unbounded bursts)
    const particles = this.particleQuery.entities;
    const excessParticles = particles.length - MAX_HIT_PARTICLES;
    for (let i = 0; i < excessParticles; i += 1) {
      particles[i]?.kill();
    }

    for (const entity of particles) {
      if (!(entity instanceof Actor) || entity.isKilled) {
        continue;
      }
      const particle = entity;
      const comp = entity.get(HitParticleComponent);
      comp.remainingSec -= dtSec;

      const damping = Math.max(0, 1 - comp.drag * dtSec);
      particle.vel = particle.vel.scale(damping);
      particle.graphics.opacity = Math.max(0, comp.remainingSec / comp.totalSec);

      if (comp.remainingSec <= 0) {
        particle.kill();
      }
    }
  }
}
