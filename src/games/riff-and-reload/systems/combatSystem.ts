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
  PLAYER_INVULN_SEC,
  PLAYER_RADIUS,
  PYRO_BARREL_BLAST_DAMAGE,
  PYRO_BARREL_BLAST_RADIUS,
} from "../config.ts";
import { createHitParticleEntity } from "../entities/hitParticleEntity.ts";
import type { MatchState } from "../state/matchState.ts";
import {
  detonateAreaBlast,
  handlePlayerDamaged,
  isBlockedByFrontalShield,
  resolveEnemyDeath,
  testBulletAgainstPillar,
} from "./arenaCollision.ts";

interface CachedEnemyEntry {
  readonly actor: Actor;
  readonly comp: EnemyComponent;
  readonly health: HealthComponent;
}

export class CombatSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly projectileQuery: Query<typeof ProjectileComponent>;
  private readonly enemyQuery: Query<typeof EnemyComponent | typeof HealthComponent>;
  private readonly playerQuery: Query<typeof WeaponComponent | typeof HealthComponent>;
  private readonly propQuery: Query<typeof ArenaPropComponent>;
  private readonly enemyActorsScratch: Actor[] = [];
  private readonly enemyEntriesScratch: CachedEnemyEntry[] = [];
  private readonly propsScratch: Actor[] = [];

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

    const player = this.playerQuery.entities.find(
      (e): e is Actor => e instanceof Actor && !e.isKilled,
    );
    const playerHealth = player?.get(HealthComponent);

    const enemies = this.enemyActorsScratch;
    const enemyEntries = this.enemyEntriesScratch;
    enemies.length = 0;
    enemyEntries.length = 0;
    for (const e of this.enemyQuery.entities) {
      if (e instanceof Actor && !e.isKilled) {
        enemies.push(e);
        enemyEntries.push({
          actor: e,
          comp: e.get(EnemyComponent),
          health: e.get(HealthComponent),
        });
      }
    }

    const props = this.propsScratch;
    props.length = 0;
    for (const e of this.propQuery.entities) {
      if (e instanceof Actor && !e.isKilled) {
        props.push(e);
      }
    }

    let enemyBulletCount = 0;

    // Tick prop hit flash
    for (const prop of props) {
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
        } else if (proj.faction === "player") {
          const bdx = bullet.pos.x - prop.pos.x;
          const bdy = bullet.pos.y - prop.pos.y;
          const rSum = proj.radius + propComp.radius;
          if (bdx * bdx + bdy * bdy <= rSum * rSum) {
            if (propComp.applyDamage(proj.damage)) {
              prop.graphics.use("flash");
              this.audio.playEnemyHit();
              if (propComp.isDestroyed) {
                prop.kill();
                detonateAreaBlast({
                  scene: this.scene,
                  state: this.state,
                  audio: this.audio,
                  input: this.input,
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
      }

      if (bulletConsumedByProp || bullet.isKilled) {
        continue;
      }

      if (proj.faction === "player") {
        const bx = bullet.pos.x;
        const by = bullet.pos.y;
        const bRadius = proj.radius;
        for (const entry of enemyEntries) {
          const enemy = entry.actor;
          if (enemy.isKilled || proj.hitEntityIds.has(enemy.id)) {
            continue;
          }
          const enemyComp = entry.comp;
          const enemyHealth = entry.health;

          const dx = bx - enemy.pos.x;
          const dy = by - enemy.pos.y;
          const hitDist = bRadius + enemyComp.radius;
          if (dx * dx + dy * dy <= hitDist * hitDist) {
            // Check frontal shield block on Shielded Roadie
            if (
              enemyComp.archetype === "shielded" &&
              !proj.bypassShield &&
              isBlockedByFrontalShield(enemy.rotation, bx, by, enemy.pos.x, enemy.pos.y)
            ) {
              this.audio.playShieldBlock();
              const bounceAngle = Math.atan2(dy, dx);
              for (let i = 0; i < 5; i += 1) {
                this.scene.add(
                  createHitParticleEntity({
                    x: bx,
                    y: by,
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
              resolveEnemyDeath({
                scene: this.scene,
                state: this.state,
                audio: this.audio,
                input: this.input,
                enemy,
                enemyComp,
                enemies,
                props,
                player,
                playerHealth,
                addKillIntensity: true,
              });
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
        if (player && playerHealth) {
          const dx = bullet.pos.x - player.pos.x;
          const dy = bullet.pos.y - player.pos.y;
          const hitDist = proj.radius + PLAYER_RADIUS;
          if (dx * dx + dy * dy <= hitDist * hitDist) {
            if (!this.state.isGodMode && playerHealth.applyDamage(proj.damage, PLAYER_INVULN_SEC)) {
              handlePlayerDamaged({
                scene: this.scene,
                state: this.state,
                audio: this.audio,
                input: this.input,
                playerHealth,
              });
            }
            bullet.kill();
          }
        }
      }
    }

    // 2. Enemy contact damage vs Player + Boss HP tracking
    let activeBossHp = 0;
    let activeBossMaxHp = 0;
    let activeEnemyCount = 0;

    for (const entry of enemyEntries) {
      const enemy = entry.actor;
      if (enemy.isKilled) {
        continue;
      }
      activeEnemyCount += 1;
      const enemyComp = entry.comp;
      const enemyHealth = entry.health;

      if (enemyComp.archetype === "boss") {
        activeBossHp = enemyHealth.hp;
        activeBossMaxHp = enemyHealth.maxHp;
      }

      if (player && playerHealth && !playerHealth.isDead && !this.state.isGodMode) {
        const dx = enemy.pos.x - player.pos.x;
        const dy = enemy.pos.y - player.pos.y;
        const hitDist = enemyComp.radius + PLAYER_RADIUS;
        if (dx * dx + dy * dy <= hitDist * hitDist) {
          if (playerHealth.applyDamage(enemyComp.contactDamage, PLAYER_INVULN_SEC)) {
            handlePlayerDamaged({
              scene: this.scene,
              state: this.state,
              audio: this.audio,
              input: this.input,
              playerHealth,
            });
          }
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
}
