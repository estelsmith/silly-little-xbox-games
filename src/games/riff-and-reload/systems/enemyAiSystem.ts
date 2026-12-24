import { Actor, System, SystemType, type Query, type Scene, type World } from "excalibur";
import { ArenaPropComponent } from "../components/arenaPropComponent.ts";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { isLiveActor } from "../../../shared/poolable.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import {
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  ENEMY_STATS,
  isBossArchetype,
} from "../config.ts";
import { createBulletEntity, type BulletSpawnOptions } from "../entities/bulletEntity.ts";
import { createEnemyEntity } from "../entities/enemyEntity.ts";
import { createFloatingTextEntity } from "../entities/floatingTextEntity.ts";
import { createStageHazardEntity } from "../entities/stageHazardEntity.ts";
import { createShockwaveRingEntity } from "../entities/vfxEntity.ts";
import type { RiffEntityPools } from "../scene/entityPools.ts";
import type { MatchState } from "../state/matchState.ts";
import { isPlayerAlive, resolveActorAgainstPillars } from "./arenaCollision.ts";

const SPREADER_VOLLEY_OFFSETS: readonly number[] = [-0.26, 0, 0.26];
const BOSS_FAN_OFFSETS: readonly number[] = [-0.42, -0.21, 0, 0.21, 0.42];
const PYRO_RIG_ENRAGED_OFFSETS: readonly number[] = [-0.54, -0.36, -0.18, 0, 0.18, 0.36, 0.54];

function clampHazardX(x: number): number {
  return Math.max(ARENA_MARGIN + 52, Math.min(ARENA_WIDTH - ARENA_MARGIN - 52, x));
}

function clampHazardY(y: number): number {
  return Math.max(ARENA_MARGIN + 52, Math.min(ARENA_HEIGHT - ARENA_MARGIN - 52, y));
}

export class EnemyAiSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly enemyQuery: Query<typeof EnemyComponent | typeof HealthComponent>;
  private readonly playerQuery: Query<typeof WeaponComponent | typeof HealthComponent>;
  private readonly propQuery: Query<typeof ArenaPropComponent>;
  private readonly propsScratch: Actor[] = [];
  private readonly alivePlayersScratch: Actor[] = [];

  constructor(
    world: World,
    private readonly scene: Scene,
    private readonly state: MatchState,
    private readonly pools?: RiffEntityPools,
  ) {
    super();
    this.enemyQuery = world.query([EnemyComponent, HealthComponent]);
    this.playerQuery = world.query([WeaponComponent, HealthComponent]);
    this.propQuery = world.query([ArenaPropComponent]);
  }

  clearScratch(): void {
    this.propsScratch.length = 0;
    this.alivePlayersScratch.length = 0;
  }

  override onUpdate(elapsedMs: number): void {
    if (this.state.isSimulationHalted) {
      return;
    }

    const alivePlayers = this.alivePlayersScratch;
    alivePlayers.length = 0;
    for (const e of this.playerQuery.entities) {
      if (e instanceof Actor && isPlayerAlive(e)) {
        alivePlayers.push(e);
      }
    }
    if (alivePlayers.length === 0) {
      return;
    }
    const props = this.propsScratch;
    props.length = 0;
    for (const e of this.propQuery.entities) {
      if (e instanceof Actor && !e.isKilled) {
        props.push(e);
      }
    }

    const dtSec = elapsedMs / 1000;

    for (const entity of this.enemyQuery.entities) {
      if (!isLiveActor(entity)) {
        continue;
      }
      const enemy = entity;
      const ai = entity.get(EnemyComponent);
      const health = entity.get(HealthComponent);
      health.tickTimers(dtSec);
      ai.decayKnockback(dtSec);
      if (ai.shieldFlashTimerSec > 0) {
        ai.shieldFlashTimerSec = Math.max(0, ai.shieldFlashTimerSec - dtSec);
      }

      // Pick nearest standing player as target
      let player = alivePlayers[0];
      if (!player) {
        continue;
      }
      if (alivePlayers.length > 1) {
        let bestDistSq =
          (player.pos.x - enemy.pos.x) * (player.pos.x - enemy.pos.x) +
          (player.pos.y - enemy.pos.y) * (player.pos.y - enemy.pos.y);
        for (let i = 1; i < alivePlayers.length; i += 1) {
          const candidate = alivePlayers[i];
          if (!candidate) continue;
          const cdx = candidate.pos.x - enemy.pos.x;
          const cdy = candidate.pos.y - enemy.pos.y;
          const cDistSq = cdx * cdx + cdy * cdy;
          if (cDistSq < bestDistSq) {
            bestDistSq = cDistSq;
            player = candidate;
          }
        }
      }

      const dx = player.pos.x - enemy.pos.x;
      const dy = player.pos.y - enemy.pos.y;
      const dist = Math.hypot(dx, dy) || 1;
      const angle = Math.atan2(dy, dx);

      // Update enemy visual state (guarded so graphics.use() only runs on state transitions)
      const nextGraphic =
        health.hitFlashTimerSec > 0
          ? "flash"
          : ai.shieldFlashTimerSec > 0 && ai.archetype === "shielded"
            ? "shield_flash"
            : ai.chargeState === "windup" && (ai.archetype === "brute" || ai.archetype === "boss")
              ? "windup"
              : ai.bossEnraged && isBossArchetype(ai.archetype)
                ? "enraged"
                : "default";
      if (ai.currentGraphicName !== nextGraphic) {
        ai.currentGraphicName = nextGraphic;
        enemy.graphics.use(nextGraphic);
      }

      // Boss Phase 2 Enrage transition at <= 50% HP
      if (isBossArchetype(ai.archetype) && !ai.bossEnraged && health.hp <= health.maxHp * 0.5) {
        ai.bossEnraged = true;
        this.state.bossEnraged = true;
        const minionType = ai.archetype === "pyro_rig" ? "pyro" : "rusher";
        const bannerText = ai.archetype === "pyro_rig" ? "MELTDOWN PHASE!" : "OVERLOAD PHASE!";
        const minionRadius = ENEMY_STATS[minionType].radius;
        if (this.pools) {
          const leftMinion = this.pools.spawnEnemy(minionType, enemy.pos.x - 58, enemy.pos.y);
          const rightMinion = this.pools.spawnEnemy(minionType, enemy.pos.x + 58, enemy.pos.y);
          resolveActorAgainstPillars(leftMinion, minionRadius, props);
          resolveActorAgainstPillars(rightMinion, minionRadius, props);
          this.pools.spawnShockwaveRing(enemy.pos.x, enemy.pos.y, 155, "#ef4444", 0.35, 5);
          this.pools.spawnFloatingText(
            enemy.pos.x,
            enemy.pos.y - 52,
            bannerText,
            "#ef4444",
            22,
            1.25,
          );
        } else {
          const leftMinion = createEnemyEntity(minionType, enemy.pos.x - 58, enemy.pos.y);
          const rightMinion = createEnemyEntity(minionType, enemy.pos.x + 58, enemy.pos.y);
          resolveActorAgainstPillars(leftMinion, minionRadius, props);
          resolveActorAgainstPillars(rightMinion, minionRadius, props);
          this.scene.add(leftMinion);
          this.scene.add(rightMinion);
          this.scene.add(
            createShockwaveRingEntity(enemy.pos.x, enemy.pos.y, 155, "#ef4444", 0.35, 5),
          );
          this.scene.add(
            createFloatingTextEntity(
              enemy.pos.x,
              enemy.pos.y - 52,
              bannerText,
              "#ef4444",
              22,
              1.25,
            ),
          );
        }
        this.scene.camera.shake(11, 11, 200);
      }

      // Brute & Amp Golem Boss telegraphed bull-charge
      if (ai.archetype === "brute" || ai.archetype === "boss") {
        if (ai.chargeState === "windup") {
          ai.chargeTimerSec -= dtSec;
          enemy.rotation = angle;
          ai.chargeAngle = angle;
          enemy.vel.setTo(ai.knockbackVelX, ai.knockbackVelY);
          if (ai.chargeTimerSec <= 0) {
            ai.chargeState = "charging";
            ai.chargeTimerSec = ai.archetype === "boss" ? 0.65 : 0.55;
          }
          resolveActorAgainstPillars(enemy, ai.radius, props);
          continue;
        }
        if (ai.chargeState === "charging") {
          ai.chargeTimerSec -= dtSec;
          const chargeSpeed = ai.archetype === "boss" ? (ai.bossEnraged ? 430 : 390) : 340;
          enemy.rotation = ai.chargeAngle;
          enemy.vel.setTo(
            Math.cos(ai.chargeAngle) * chargeSpeed + ai.knockbackVelX,
            Math.sin(ai.chargeAngle) * chargeSpeed + ai.knockbackVelY,
          );
          if (ai.chargeTimerSec <= 0) {
            ai.chargeState = "none";
            ai.chargeCooldownSec = ai.archetype === "boss" ? (ai.bossEnraged ? 3.8 : 5.2) : 3.2;
          }
          resolveActorAgainstPillars(enemy, ai.radius, props);
          continue;
        }
        ai.chargeCooldownSec -= dtSec;
        if (ai.chargeCooldownSec <= 0 && dist < 440 && dist > 105) {
          ai.chargeState = "windup";
          ai.chargeTimerSec = 0.55;
          ai.chargeAngle = angle;
          enemy.vel.setTo(0, 0);
          continue;
        }
      }

      enemy.rotation = angle;

      // Steering by archetype (enraged bosses move 22% faster)
      const effectiveSpeed = ai.bossEnraged ? ai.speed * 1.22 : ai.speed;
      let baseVx: number;
      let baseVy: number;
      if (ai.preferredRange > 0 && dist < ai.preferredRange) {
        const strafeAngle = angle + Math.PI / 2;
        baseVx = Math.cos(strafeAngle) * effectiveSpeed * 0.75;
        baseVy = Math.sin(strafeAngle) * effectiveSpeed * 0.75;
      } else {
        baseVx = (dx / dist) * effectiveSpeed;
        baseVy = (dy / dist) * effectiveSpeed;
      }
      enemy.vel.setTo(baseVx + ai.knockbackVelX, baseVy + ai.knockbackVelY);

      // Push out of Amp Pillars and clamp to arena bounds
      resolveActorAgainstPillars(enemy, ai.radius, props);

      // Pyro Stage Rig Boss telegraphed mortar barrages
      if (ai.archetype === "pyro_rig") {
        ai.mortarCooldownSec -= dtSec;
        if (ai.mortarCooldownSec <= 0) {
          ai.mortarCooldownSec = ai.bossEnraged ? 2.6 : 3.4;
          const mortarCount = ai.bossEnraged ? 3 : 2;
          for (let i = 0; i < mortarCount; i += 1) {
            const scatterAngle = angle + (i - (mortarCount - 1) / 2) * 1.25;
            const scatterDist = i === 0 ? 20 : 95;
            const targetX = clampHazardX(player.pos.x + Math.cos(scatterAngle) * scatterDist);
            const targetY = clampHazardY(player.pos.y + Math.sin(scatterAngle) * scatterDist);
            if (this.pools) {
              this.pools.spawnStageHazard("mortar", targetX, targetY);
            } else {
              this.scene.add(createStageHazardEntity("mortar", targetX, targetY));
            }
          }
          this.state.addIntensity(0.14);
        }
      }

      // Shooting archetypes
      if (ai.fireCooldownSec > 0) {
        ai.fireTimerSec -= dtSec;
        if (ai.fireTimerSec <= 0) {
          const cadenceMult = ai.bossEnraged ? 0.78 : 1;
          ai.fireTimerSec = ai.fireCooldownSec * cadenceMult;

          if (ai.archetype === "shooter") {
            this.spawnEnemyBullet({
              x: enemy.pos.x,
              y: enemy.pos.y,
              angle,
              speed: 320,
              damage: 14,
              faction: "enemy",
            });
            this.state.addIntensity(0.06);
          } else if (ai.archetype === "spreader") {
            for (const offset of SPREADER_VOLLEY_OFFSETS) {
              this.spawnEnemyBullet({
                x: enemy.pos.x,
                y: enemy.pos.y,
                angle: angle + offset,
                speed: 270,
                damage: 12,
                faction: "enemy",
              });
            }
            this.state.addIntensity(0.1);
          } else if (ai.archetype === "boss") {
            const patternCount = ai.bossEnraged ? 3 : 2;
            ai.bossPatternIndex = (ai.bossPatternIndex + 1) % patternCount;
            if (ai.bossPatternIndex === 0) {
              // Radial spiral burst
              const count = ai.bossEnraged ? 12 : 10;
              for (let i = 0; i < count; i += 1) {
                const a = angle + (i / count) * Math.PI * 2;
                this.spawnEnemyBullet({
                  x: enemy.pos.x,
                  y: enemy.pos.y,
                  angle: a,
                  speed: ai.bossEnraged ? 265 : 245,
                  damage: 15,
                  faction: "enemy",
                });
              }
            } else if (ai.bossPatternIndex === 1) {
              // Heavy 5-shot aimed fan
              for (const offset of BOSS_FAN_OFFSETS) {
                this.spawnEnemyBullet({
                  x: enemy.pos.x,
                  y: enemy.pos.y,
                  angle: angle + offset,
                  speed: 315,
                  damage: 16,
                  faction: "enemy",
                });
              }
            } else {
              // Enraged Pattern 2: Staggered crimson overload ring + visual shockwave
              if (this.pools) {
                this.pools.spawnShockwaveRing(enemy.pos.x, enemy.pos.y, 130, "#ef4444", 0.3, 4);
              } else {
                this.scene.add(
                  createShockwaveRingEntity(enemy.pos.x, enemy.pos.y, 130, "#ef4444", 0.3, 4),
                );
              }
              const count = 8;
              for (let i = 0; i < count; i += 1) {
                const a = angle + (i / count) * Math.PI * 2 + 0.2;
                this.spawnEnemyBullet({
                  x: enemy.pos.x,
                  y: enemy.pos.y,
                  angle: a,
                  speed: 300,
                  damage: 16,
                  faction: "enemy",
                });
              }
            }
            this.state.addIntensity(0.16);
          } else if (ai.archetype === "pyro_rig") {
            // Pyro Stage Rig ember fan
            const offsets = ai.bossEnraged ? PYRO_RIG_ENRAGED_OFFSETS : BOSS_FAN_OFFSETS;
            for (const offset of offsets) {
              this.spawnEnemyBullet({
                x: enemy.pos.x,
                y: enemy.pos.y,
                angle: angle + offset,
                speed: ai.bossEnraged ? 305 : 275,
                damage: 15,
                faction: "enemy",
              });
            }
            this.state.addIntensity(0.14);
          }
        }
      }
    }
  }

  private spawnEnemyBullet(options: BulletSpawnOptions): void {
    if (this.pools) {
      this.pools.spawnBullet(options);
    } else {
      this.scene.add(createBulletEntity(options));
    }
  }
}
