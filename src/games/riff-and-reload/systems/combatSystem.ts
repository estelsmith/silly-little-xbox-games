import { Actor, System, SystemType, type Query, type Scene, type World } from "excalibur";
import type { MetalAudioEngine } from "../audio/metalAudio.ts";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { ProjectileComponent } from "../components/projectileComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import { PLAYER_INVULN_SEC, PLAYER_RADIUS } from "../config.ts";
import { createHitParticleEntity } from "../entities/hitParticleEntity.ts";
import { createPickupEntity } from "../entities/pickupEntity.ts";
import { rollPickupDrop, type MatchState } from "../state/matchState.ts";

export class CombatSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly projectileQuery: Query<typeof ProjectileComponent>;
  private readonly enemyQuery: Query<typeof EnemyComponent | typeof HealthComponent>;
  private readonly playerQuery: Query<typeof WeaponComponent | typeof HealthComponent>;

  constructor(
    world: World,
    private readonly scene: Scene,
    private readonly state: MatchState,
    private readonly audio: MetalAudioEngine,
  ) {
    super();
    this.projectileQuery = world.query([ProjectileComponent]);
    this.enemyQuery = world.query([EnemyComponent, HealthComponent]);
    this.playerQuery = world.query([WeaponComponent, HealthComponent]);
  }

  override onUpdate(elapsedMs: number): void {
    if (this.state.isSimulationHalted) {
      return;
    }

    const firstPlayer = this.playerQuery.entities[0];
    const player = firstPlayer instanceof Actor ? firstPlayer : undefined;
    const playerHealth = player?.get(HealthComponent);
    let enemyBulletCount = 0;

    // 1. Projectiles vs Enemies & Player
    for (const projEntity of this.projectileQuery.entities) {
      if (!(projEntity instanceof Actor) || projEntity.isKilled) {
        continue;
      }
      const bullet = projEntity;
      const proj = projEntity.get(ProjectileComponent);

      if (proj.faction === "player") {
        for (const enemyEntity of this.enemyQuery.entities) {
          if (!(enemyEntity instanceof Actor) || enemyEntity.isKilled) {
            continue;
          }
          const enemy = enemyEntity;
          const enemyComp = enemyEntity.get(EnemyComponent);
          const enemyHealth = enemyEntity.get(HealthComponent);

          if (bullet.pos.distance(enemy.pos) <= proj.radius + enemyComp.radius) {
            if (!enemyHealth.applyDamage(proj.damage)) {
              continue;
            }
            this.audio.playEnemyHit();
            this.state.addIntensity(0.06);

            // Spawn directional hit particles flying along the bullet's travel direction
            const impactAngle = Math.atan2(bullet.vel.y, bullet.vel.x);
            for (let i = 0; i < 6; i += 1) {
              this.scene.add(
                createHitParticleEntity({
                  x: enemy.pos.x,
                  y: enemy.pos.y,
                  directionAngle: impactAngle,
                  colorHex: enemyComp.baseColorHex,
                }),
              );
            }

            if (enemyHealth.isDead) {
              this.state.score += enemyComp.scoreValue;
              this.audio.playEnemyDeath();
              this.state.addIntensity(0.1);

              const drop = rollPickupDrop();
              if (drop) {
                this.scene.add(createPickupEntity(drop, enemy.pos.x, enemy.pos.y));
              }
              enemy.kill();
            }

            bullet.kill();
            break;
          }
        }
      } else {
        enemyBulletCount += 1;
        if (
          player &&
          playerHealth &&
          bullet.pos.distance(player.pos) <= proj.radius + PLAYER_RADIUS
        ) {
          if (!this.state.isGodMode && playerHealth.applyDamage(proj.damage, PLAYER_INVULN_SEC)) {
            this.onPlayerDamaged(playerHealth);
          }
          bullet.kill();
        }
      }
    }

    // 2. Enemy contact damage vs Player
    if (player && playerHealth && !playerHealth.isDead && !this.state.isGodMode) {
      for (const enemyEntity of this.enemyQuery.entities) {
        if (!(enemyEntity instanceof Actor) || enemyEntity.isKilled) {
          continue;
        }
        const enemy = enemyEntity;
        const enemyComp = enemyEntity.get(EnemyComponent);
        if (enemy.pos.distance(player.pos) <= enemyComp.radius + PLAYER_RADIUS) {
          if (playerHealth.applyDamage(enemyComp.contactDamage, PLAYER_INVULN_SEC)) {
            this.onPlayerDamaged(playerHealth);
          }
        }
      }
    }

    // 3. Update reactive metal intensity
    this.state.decayIntensity(
      elapsedMs / 1000,
      this.enemyQuery.entities.length,
      enemyBulletCount,
    );
    this.audio.setIntensity(this.state.intensity);
  }

  private onPlayerDamaged(playerHealth: HealthComponent): void {
    this.audio.playPlayerHit();
    this.scene.camera.shake(9, 9, 180);
    this.state.addIntensity(0.25);

    if (playerHealth.isDead) {
      this.state.isGameOver = true;
    }
  }
}
