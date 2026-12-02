import { Actor, System, SystemType, vec, type Query, type Scene, type World } from "excalibur";
import type { MetalAudioEngine } from "../audio/metalAudio.ts";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { GrenadeComponent } from "../components/grenadeComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import {
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  GRENADE_SHAKE_DURATION_MS,
  GRENADE_SHAKE_INTENSITY,
} from "../config.ts";
import { createHitParticleEntity } from "../entities/hitParticleEntity.ts";
import { createPickupEntity } from "../entities/pickupEntity.ts";
import { computeGrenadeBlinkRateHz, rollPickupDrop, type MatchState } from "../state/matchState.ts";

export class GrenadeSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly grenadeQuery: Query<typeof GrenadeComponent>;
  private readonly enemyQuery: Query<typeof EnemyComponent | typeof HealthComponent>;

  constructor(
    world: World,
    private readonly scene: Scene,
    private readonly state: MatchState,
    private readonly audio: MetalAudioEngine,
  ) {
    super();
    this.grenadeQuery = world.query([GrenadeComponent]);
    this.enemyQuery = world.query([EnemyComponent, HealthComponent]);
  }

  override onUpdate(elapsedMs: number): void {
    if (this.state.isSimulationHalted) {
      return;
    }

    const dtSec = elapsedMs / 1000;

    for (const entity of this.grenadeQuery.entities) {
      if (!(entity instanceof Actor)) {
        continue;
      }
      const grenade = entity;
      const comp = entity.get(GrenadeComponent);

      // Apply friction so grenade slides to a stop
      const damping = Math.max(0, 1 - comp.drag * dtSec);
      grenade.vel = grenade.vel.scale(damping);

      // Bounce off arena walls
      if (grenade.pos.x < ARENA_MARGIN || grenade.pos.x > ARENA_WIDTH - ARENA_MARGIN) {
        grenade.vel.x *= -0.6;
        grenade.pos.x = Math.max(ARENA_MARGIN, Math.min(ARENA_WIDTH - ARENA_MARGIN, grenade.pos.x));
      }
      if (grenade.pos.y < ARENA_MARGIN || grenade.pos.y > ARENA_HEIGHT - ARENA_MARGIN) {
        grenade.vel.y *= -0.6;
        grenade.pos.y = Math.max(
          ARENA_MARGIN,
          Math.min(ARENA_HEIGHT - ARENA_MARGIN, grenade.pos.y),
        );
      }

      // Fuse countdown + accelerating blink
      comp.remainingFuseSec -= dtSec;
      const blinkHz = computeGrenadeBlinkRateHz(comp.remainingFuseSec, comp.totalFuseSec);
      comp.blinkPhase += dtSec * blinkHz * Math.PI * 2;
      const isLit = Math.sin(comp.blinkPhase) >= 0;
      grenade.graphics.opacity = isLit ? 1 : 0.25;
      const scale = isLit ? 1.18 : 0.92;
      grenade.scale = vec(scale, scale);

      if (comp.remainingFuseSec <= 0) {
        this.detonate(grenade, comp);
      }
    }
  }

  private detonate(grenade: Actor, comp: GrenadeComponent): void {
    // Area-of-effect damage to all enemies in blast radius
    for (const enemyEntity of this.enemyQuery.entities) {
      if (!(enemyEntity instanceof Actor) || enemyEntity.isKilled) {
        continue;
      }
      const enemy = enemyEntity;
      const health = enemyEntity.get(HealthComponent);
      const enemyComp = enemyEntity.get(EnemyComponent);

      const dist = enemy.pos.distance(grenade.pos);
      if (dist <= comp.explosionRadius + enemyComp.radius) {
        if (!health.applyDamage(comp.damage)) {
          continue;
        }

        const pushAngle = Math.atan2(enemy.pos.y - grenade.pos.y, enemy.pos.x - grenade.pos.x);
        for (let i = 0; i < 6; i += 1) {
          this.scene.add(
            createHitParticleEntity({
              x: enemy.pos.x,
              y: enemy.pos.y,
              directionAngle: pushAngle,
              colorHex: "#fde047",
              speed: 320,
              radius: 4,
              lifetimeSec: 0.35,
            }),
          );
        }

        if (health.isDead) {
          this.state.score += enemyComp.scoreValue;
          const drop = rollPickupDrop();
          if (drop) {
            this.scene.add(createPickupEntity(drop, enemy.pos.x, enemy.pos.y));
          }
          enemy.kill();
        }
      }
    }

    // Radial explosion burst particles
    const burstCount = 24;
    for (let i = 0; i < burstCount; i += 1) {
      const angle = (i / burstCount) * Math.PI * 2;
      this.scene.add(
        createHitParticleEntity({
          x: grenade.pos.x,
          y: grenade.pos.y,
          directionAngle: angle,
          colorHex: i % 2 === 0 ? "#f97316" : "#fde047",
          speed: 380,
          radius: 5.5,
          lifetimeSec: 0.38,
        }),
      );
    }

    this.scene.camera.shake(
      GRENADE_SHAKE_INTENSITY,
      GRENADE_SHAKE_INTENSITY,
      GRENADE_SHAKE_DURATION_MS,
    );
    this.audio.playGrenadeExplosion();
    this.state.addIntensity(0.35);
    grenade.kill();
  }
}
