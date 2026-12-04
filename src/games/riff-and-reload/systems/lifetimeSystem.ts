import { Actor, Label, System, SystemType, type Query, type World } from "excalibur";
import { FloatingTextComponent } from "../components/floatingTextComponent.ts";
import { HitParticleComponent } from "../components/hitParticleComponent.ts";
import { ProjectileComponent } from "../components/projectileComponent.ts";
import { ShellCasingComponent } from "../components/shellCasingComponent.ts";
import { VfxComponent } from "../components/vfxComponent.ts";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  MAX_FLOATING_TEXTS,
  MAX_HIT_PARTICLES,
  MAX_SCORCH_MARKS,
  MAX_SHELL_CASINGS,
  MAX_VFX_ENTITIES,
} from "../config.ts";
import type { MatchState } from "../state/matchState.ts";

export class LifetimeSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly projectileQuery: Query<typeof ProjectileComponent>;
  private readonly casingQuery: Query<typeof ShellCasingComponent>;
  private readonly particleQuery: Query<typeof HitParticleComponent>;
  private readonly vfxQuery: Query<typeof VfxComponent>;
  private readonly textQuery: Query<typeof FloatingTextComponent>;

  constructor(
    world: World,
    private readonly state: MatchState,
  ) {
    super();
    this.projectileQuery = world.query([ProjectileComponent]);
    this.casingQuery = world.query([ShellCasingComponent]);
    this.particleQuery = world.query([HitParticleComponent]);
    this.vfxQuery = world.query([VfxComponent]);
    this.textQuery = world.query([FloatingTextComponent]);
  }

  override onUpdate(elapsedMs: number): void {
    if (this.state.isSimulationHalted) {
      return;
    }

    const dtSec = elapsedMs / 1000;

    // 1. Projectiles: TTL + out-of-bounds cleanup
    for (const entity of this.projectileQuery.entities) {
      if (!(entity instanceof Actor) || entity.isKilled) {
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

      const damping = Math.exp(-comp.drag * dtSec);
      casing.vel.scaleEqual(damping);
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

      const damping = Math.exp(-comp.drag * dtSec);
      particle.vel.scaleEqual(damping);
      particle.graphics.opacity = Math.max(0, comp.remainingSec / comp.totalSec);

      if (comp.remainingSec <= 0) {
        particle.kill();
      }
    }

    // 4. VFX entities (shockwave rings, muzzle flashes, dash ghosts, scorch marks)
    const vfxList = this.vfxQuery.entities;
    let scorchCount = 0;
    for (const entity of vfxList) {
      if (!entity.isKilled && entity.get(VfxComponent).kind === "scorch") {
        scorchCount += 1;
      }
    }
    let excessScorch = scorchCount - MAX_SCORCH_MARKS;
    if (excessScorch > 0) {
      for (const entity of vfxList) {
        if (excessScorch <= 0) break;
        if (!entity.isKilled && entity.get(VfxComponent).kind === "scorch") {
          entity.kill();
          excessScorch -= 1;
        }
      }
    }
    const excessVfx = vfxList.length - MAX_VFX_ENTITIES;
    for (let i = 0; i < excessVfx; i += 1) {
      vfxList[i]?.kill();
    }

    for (const entity of vfxList) {
      if (!(entity instanceof Actor) || entity.isKilled) {
        continue;
      }
      const comp = entity.get(VfxComponent);
      comp.remainingSec -= dtSec;
      const progress = 1 - Math.max(0, comp.remainingSec) / comp.totalSec;
      if (comp.kind !== "beam") {
        const scale = comp.startScale + (comp.endScale - comp.startScale) * progress;
        entity.scale.setTo(scale, scale);
      }

      if (comp.kind === "scorch") {
        // Scorch stays visible, then gently fades during final 3s
        const fade = comp.remainingSec < 3 ? Math.max(0, comp.remainingSec / 3) : 1;
        entity.graphics.opacity = comp.startOpacity * fade;
      } else if (comp.kind !== "beam") {
        entity.graphics.opacity = Math.max(0, comp.startOpacity * (1 - progress));
      }

      if (comp.remainingSec <= 0) {
        entity.kill();
      }
    }

    // 5. Floating text popups
    const texts = this.textQuery.entities;
    const excessTexts = texts.length - MAX_FLOATING_TEXTS;
    for (let i = 0; i < excessTexts; i += 1) {
      texts[i]?.kill();
    }

    for (const entity of texts) {
      if (!(entity instanceof Label) || entity.isKilled) {
        continue;
      }
      const comp = entity.get(FloatingTextComponent);
      comp.remainingSec -= dtSec;
      entity.pos.y -= comp.riseSpeedPxPerSec * dtSec;
      const opacity = Math.max(0, comp.remainingSec / comp.totalSec);
      entity.graphics.opacity = opacity;
      for (const child of entity.children) {
        if (child instanceof Actor) {
          child.graphics.opacity = opacity;
        }
      }
      if (comp.remainingSec <= 0) {
        entity.kill();
      }
    }
  }
}
