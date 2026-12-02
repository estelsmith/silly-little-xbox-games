import { Actor, System, SystemType, type Query, type Scene, type World } from "excalibur";
import type { InputReader } from "../../../shared/input.ts";
import type { MetalAudioEngine } from "../audio/metalAudio.ts";
import { ArenaPropComponent } from "../components/arenaPropComponent.ts";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { ProjectileComponent } from "../components/projectileComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import {
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  HITSTOP_BIG_KILL_SEC,
  PLAYER_INVULN_SEC,
  PLAYER_RADIUS,
  PYRO_BARREL_BLAST_DAMAGE,
  PYRO_BARREL_BLAST_RADIUS,
} from "../config.ts";
import { createFloatingTextEntity } from "../entities/floatingTextEntity.ts";
import { createHitParticleEntity } from "../entities/hitParticleEntity.ts";
import { createPickupEntity } from "../entities/pickupEntity.ts";
import { rollPickupDrop, type MatchState } from "../state/matchState.ts";
import {
  detonateAreaBlast,
  isBlockedByFrontalShield,
  testBulletAgainstPillar,
} from "./arenaCollision.ts";

export class CombatSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly projectileQuery: Query<typeof ProjectileComponent>;
  private readonly enemyQuery: Query<typeof EnemyComponent | typeof HealthComponent>;
  private readonly playerQuery: Query<typeof WeaponComponent | typeof HealthComponent>;
  private readonly propQuery: Query<typeof ArenaPropComponent>;

  constructor(
    world: World,
    private readonly scene: Scene,
    private readonly state: MatchState,
    private readonly audio: MetalAudioEngine,
    private readonly input?: InputReader,
  ) {
    super();
    this.projectileQuery = world.query([ProjectileComponent]);
    this.enemyQuery = world.query([EnemyComponent, HealthComponent]);
    this.playerQuery = world.query([WeaponComponent, HealthComponent]);
    this.propQuery = world.query([ArenaPropComponent]);
  }

  override onUpdate(elapsedMs: number): void {
    if (this.state.isSimulationHalted) {
      return;
    }

    const dtSec = elapsedMs / 1000;
    this.state.tickCombo(dtSec);

    const firstPlayer = this.playerQuery.entities[0];
    const player = firstPlayer instanceof Actor ? firstPlayer : undefined;
    const playerHealth = player?.get(HealthComponent);
    const enemies = this.enemyQuery.entities.filter((e): e is Actor => e instanceof Actor);
    const props = this.propQuery.entities.filter((e): e is Actor => e instanceof Actor);
    let enemyBulletCount = 0;

    // Tick prop hit flash
    for (const prop of props) {
      if (prop.isKilled) continue;
      const comp = prop.get(ArenaPropComponent);
      if (comp.kind === "barrel" && comp.hitFlashTimerSec > 0) {
        comp.hitFlashTimerSec = Math.max(0, comp.hitFlashTimerSec - dtSec);
        prop.graphics.use(comp.hitFlashTimerSec > 0 ? "flash" : "default");
      }
    }

    // 1. Projectiles vs Arena Walls (Ricochet), Props (Pillars & Barrels), Enemies, and Player
    for (const projEntity of this.projectileQuery.entities) {
      if (!(projEntity instanceof Actor) || projEntity.isKilled) {
        continue;
      }
      const bullet = projEntity;
      const proj = projEntity.get(ProjectileComponent);

      // Arena perimeter ricochet for player bullets with Ricochet Rounds perk
      if (proj.faction === "player" && proj.ricochetsRemaining > 0) {
        let bounced = false;
        if (bullet.pos.x <= ARENA_MARGIN + proj.radius && bullet.vel.x < 0) {
          bullet.vel.x *= -1;
          bullet.pos.x = ARENA_MARGIN + proj.radius;
          bounced = true;
        } else if (bullet.pos.x >= ARENA_WIDTH - ARENA_MARGIN - proj.radius && bullet.vel.x > 0) {
          bullet.vel.x *= -1;
          bullet.pos.x = ARENA_WIDTH - ARENA_MARGIN - proj.radius;
          bounced = true;
        }
        if (bullet.pos.y <= ARENA_MARGIN + proj.radius && bullet.vel.y < 0) {
          bullet.vel.y *= -1;
          bullet.pos.y = ARENA_MARGIN + proj.radius;
          bounced = true;
        } else if (bullet.pos.y >= ARENA_HEIGHT - ARENA_MARGIN - proj.radius && bullet.vel.y > 0) {
          bullet.vel.y *= -1;
          bullet.pos.y = ARENA_HEIGHT - ARENA_MARGIN - proj.radius;
          bounced = true;
        }
        if (bounced) {
          proj.ricochetsRemaining -= 1;
          bullet.rotation = Math.atan2(bullet.vel.y, bullet.vel.x);
          proj.hitEntityIds.clear();
        }
      }

      // Check solid Amp Pillars & Explosive Pyro Barrels
      let bulletConsumedByProp = false;
      for (const prop of props) {
        if (prop.isKilled) continue;
        const propComp = prop.get(ArenaPropComponent);

        if (propComp.kind === "pillar") {
          const hitNormal = testBulletAgainstPillar(bullet.pos.x, bullet.pos.y, proj.radius, prop);
          if (hitNormal) {
            if (proj.faction === "player" && proj.ricochetsRemaining > 0) {
              proj.ricochetsRemaining -= 1;
              if (hitNormal.nx !== 0) bullet.vel.x *= -1;
              if (hitNormal.ny !== 0) bullet.vel.y *= -1;
              bullet.rotation = Math.atan2(bullet.vel.y, bullet.vel.x);
              proj.hitEntityIds.clear();
            } else {
              for (let i = 0; i < 3; i += 1) {
                this.scene.add(
                  createHitParticleEntity({
                    x: bullet.pos.x,
                    y: bullet.pos.y,
                    directionAngle: Math.atan2(hitNormal.ny, hitNormal.nx),
                    colorHex: "#94a3b8",
                    speed: 180,
                    radius: 2.5,
                    lifetimeSec: 0.2,
                  }),
                );
              }
              bullet.kill();
              bulletConsumedByProp = true;
            }
            break;
          }
        } else if (
          proj.faction === "player" &&
          bullet.pos.distance(prop.pos) <= proj.radius + propComp.radius
        ) {
          if (propComp.applyDamage(proj.damage)) {
            prop.graphics.use("flash");
            this.audio.playEnemyHit();
            if (propComp.isDestroyed) {
              prop.kill();
              detonateAreaBlast({
                scene: this.scene,
                state: this.state,
                audio: this.audio,
                x: prop.pos.x,
                y: prop.pos.y,
                radius: PYRO_BARREL_BLAST_RADIUS,
                damage: PYRO_BARREL_BLAST_DAMAGE,
                ringColorHex: "#f97316",
                enemies,
                props,
                player,
                labelText: "PYRO BLAST!",
              });
              this.scene.camera.shake(12, 12, 220);
              this.input?.rumble?.({ durationMs: 180, weakMagnitude: 0.8, strongMagnitude: 0.7 });
              this.state.addIntensity(0.28);
            }
          }
          if (proj.pierceRemaining > 0) {
            proj.pierceRemaining -= 1;
          } else {
            bullet.kill();
            bulletConsumedByProp = true;
          }
          break;
        }
      }

      if (bulletConsumedByProp || bullet.isKilled) {
        continue;
      }

      if (proj.faction === "player") {
        for (const enemy of enemies) {
          if (enemy.isKilled || proj.hitEntityIds.has(enemy.id)) {
            continue;
          }
          const enemyComp = enemy.get(EnemyComponent);
          const enemyHealth = enemy.get(HealthComponent);

          if (bullet.pos.distance(enemy.pos) <= proj.radius + enemyComp.radius) {
            // Check frontal shield block on Shielded Roadie
            if (
              enemyComp.archetype === "shielded" &&
              !proj.bypassShield &&
              isBlockedByFrontalShield(
                enemy.rotation,
                bullet.pos.x,
                bullet.pos.y,
                enemy.pos.x,
                enemy.pos.y,
              )
            ) {
              this.audio.playShieldBlock();
              const bounceAngle = Math.atan2(
                bullet.pos.y - enemy.pos.y,
                bullet.pos.x - enemy.pos.x,
              );
              for (let i = 0; i < 5; i += 1) {
                this.scene.add(
                  createHitParticleEntity({
                    x: bullet.pos.x,
                    y: bullet.pos.y,
                    directionAngle: bounceAngle,
                    colorHex: "#67e8f9",
                    speed: 240,
                    radius: 3,
                    lifetimeSec: 0.22,
                  }),
                );
              }
              bullet.kill();
              break;
            }

            if (!enemyHealth.applyDamage(proj.damage)) {
              continue;
            }
            proj.hitEntityIds.add(enemy.id);
            this.audio.playEnemyHit();
            this.state.addIntensity(0.055);

            // Directional knockback + impact particles
            const impactAngle = Math.atan2(bullet.vel.y, bullet.vel.x);
            enemyComp.applyKnockback(impactAngle, proj.knockback);
            for (let i = 0; i < 6; i += 1) {
              this.scene.add(
                createHitParticleEntity({
                  x: enemy.pos.x,
                  y: enemy.pos.y,
                  directionAngle: impactAngle,
                  colorHex: proj.amped ? "#fde047" : enemyComp.baseColorHex,
                }),
              );
            }

            if (enemyHealth.isDead) {
              const { pointsAwarded, shouldVampHeal } = this.state.registerKill(
                enemyComp.scoreValue,
              );
              if (shouldVampHeal && playerHealth) {
                playerHealth.heal(6);
                this.scene.add(
                  createFloatingTextEntity(enemy.pos.x, enemy.pos.y - 24, "+6 HP", "#4ade80", 16),
                );
              }
              this.scene.add(
                createFloatingTextEntity(
                  enemy.pos.x,
                  enemy.pos.y - 10,
                  `+${String(pointsAwarded)}`,
                  this.state.comboMultiplier >= 3 ? "#fb923c" : "#fde047",
                  this.state.comboMultiplier >= 3 ? 18 : 15,
                  0.65,
                ),
              );

              this.audio.playEnemyDeath();
              this.state.addIntensity(0.1);

              const isBoss = enemyComp.archetype === "boss";
              const isPyro = enemyComp.archetype === "pyro";
              const isBrute = enemyComp.archetype === "brute";

              if (isBoss) {
                this.scene.add(createPickupEntity("health", enemy.pos.x - 20, enemy.pos.y));
                this.scene.add(createPickupEntity("grenade", enemy.pos.x + 20, enemy.pos.y));
                this.scene.add(
                  createFloatingTextEntity(
                    enemy.pos.x,
                    enemy.pos.y - 36,
                    "AMP GOLEM SHREDDED!",
                    "#fde047",
                    24,
                    1.3,
                  ),
                );
                this.state.triggerHitstop(HITSTOP_BIG_KILL_SEC * 1.8);
                this.scene.camera.shake(16, 16, 320);
                this.input?.rumble?.({ durationMs: 280, weakMagnitude: 1, strongMagnitude: 0.9 });
              } else {
                const drop = rollPickupDrop();
                if (drop) {
                  this.scene.add(createPickupEntity(drop, enemy.pos.x, enemy.pos.y));
                }
                if (isBrute) {
                  this.state.triggerHitstop(HITSTOP_BIG_KILL_SEC);
                }
              }

              enemy.kill();

              // Pyro enemy explodes on death, damaging nearby enemies (and player if too close)
              if (isPyro) {
                detonateAreaBlast({
                  scene: this.scene,
                  state: this.state,
                  audio: this.audio,
                  x: enemy.pos.x,
                  y: enemy.pos.y,
                  radius: 115,
                  damage: 85,
                  ringColorHex: "#eab308",
                  enemies,
                  props,
                  player,
                  damagePlayerAmount: 18,
                  labelText: "PYRO BOOM!",
                  onPlayerDamaged: (ph) => {
                    this.onPlayerDamaged(ph);
                  },
                });
                this.scene.camera.shake(10, 10, 180);
              }
            }

            if (proj.pierceRemaining > 0) {
              proj.pierceRemaining -= 1;
            } else {
              bullet.kill();
              break;
            }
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

    // 2. Enemy contact damage vs Player + Boss HP tracking
    let activeBossHp = 0;
    let activeBossMaxHp = 0;
    let activeEnemyCount = 0;

    for (const enemy of enemies) {
      if (enemy.isKilled) {
        continue;
      }
      activeEnemyCount += 1;
      const enemyComp = enemy.get(EnemyComponent);
      const enemyHealth = enemy.get(HealthComponent);

      if (enemyComp.archetype === "boss") {
        activeBossHp = enemyHealth.hp;
        activeBossMaxHp = enemyHealth.maxHp;
      }

      if (
        player &&
        playerHealth &&
        !playerHealth.isDead &&
        !this.state.isGodMode &&
        enemy.pos.distance(player.pos) <= enemyComp.radius + PLAYER_RADIUS
      ) {
        if (playerHealth.applyDamage(enemyComp.contactDamage, PLAYER_INVULN_SEC)) {
          this.onPlayerDamaged(playerHealth);
        }
      }
    }

    this.state.bossHp = activeBossHp;
    this.state.bossMaxHp = activeBossMaxHp;

    // 3. Update reactive metal intensity, overdrive, boss breakdown, and beat phase
    this.state.decayIntensity(dtSec, activeEnemyCount, enemyBulletCount);
    this.audio.setIntensity(this.state.intensity);
    this.audio.setOverdrive(this.state.isOverdrive);
    this.audio.setBossMode(activeBossMaxHp > 0);
    this.state.beatPhase = this.audio.getBeatPhase();
  }

  private onPlayerDamaged(playerHealth: HealthComponent): void {
    this.state.resetCombo();
    this.audio.playPlayerHit();
    this.scene.camera.shake(9, 9, 180);
    this.input?.rumble?.({ durationMs: 190, weakMagnitude: 0.75, strongMagnitude: 0.8 });
    this.state.addIntensity(0.25);

    if (playerHealth.isDead) {
      this.state.persistRecord();
      this.state.isGameOver = true;
    }
  }
}
