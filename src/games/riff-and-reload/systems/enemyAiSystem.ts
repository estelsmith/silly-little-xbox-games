import { Actor, System, SystemType, type Query, type Scene, type World } from "excalibur";
import { ArenaPropComponent } from "../components/arenaPropComponent.ts";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import { createBulletEntity } from "../entities/bulletEntity.ts";
import { createEnemyEntity } from "../entities/enemyEntity.ts";
import { createFloatingTextEntity } from "../entities/floatingTextEntity.ts";
import type { MatchState } from "../state/matchState.ts";
import { resolveActorAgainstPillars } from "./arenaCollision.ts";

export class EnemyAiSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly enemyQuery: Query<typeof EnemyComponent | typeof HealthComponent>;
  private readonly playerQuery: Query<typeof WeaponComponent | typeof HealthComponent>;
  private readonly propQuery: Query<typeof ArenaPropComponent>;
  private readonly propsScratch: Actor[] = [];

  constructor(
    world: World,
    private readonly scene: Scene,
    private readonly state: MatchState,
  ) {
    super();
    this.enemyQuery = world.query([EnemyComponent, HealthComponent]);
    this.playerQuery = world.query([WeaponComponent, HealthComponent]);
    this.propQuery = world.query([ArenaPropComponent]);
  }

  override onUpdate(elapsedMs: number): void {
    if (this.state.isSimulationHalted) {
      return;
    }

    const player = this.playerQuery.entities.find(
      (e): e is Actor => e instanceof Actor && !e.isKilled,
    );
    if (!player) {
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
      if (!(entity instanceof Actor) || entity.isKilled) {
        continue;
      }
      const enemy = entity;
      const ai = entity.get(EnemyComponent);
      const health = entity.get(HealthComponent);
      health.tickTimers(dtSec);
      ai.decayKnockback(dtSec);

      const dx = player.pos.x - enemy.pos.x;
      const dy = player.pos.y - enemy.pos.y;
      const dist = Math.hypot(dx, dy) || 1;
      const angle = Math.atan2(dy, dx);

      // Update white hit-flash or charge windup graphic (zero per-frame allocations)
      if (health.hitFlashTimerSec > 0) {
        enemy.graphics.use("flash");
      } else if (ai.chargeState === "windup") {
        enemy.graphics.use("windup");
      } else {
        enemy.graphics.use("default");
      }

      // Brute & Boss telegraphed bull-charge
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
          const chargeSpeed = ai.archetype === "boss" ? 390 : 340;
          enemy.rotation = ai.chargeAngle;
          enemy.vel.setTo(
            Math.cos(ai.chargeAngle) * chargeSpeed + ai.knockbackVelX,
            Math.sin(ai.chargeAngle) * chargeSpeed + ai.knockbackVelY,
          );
          if (ai.chargeTimerSec <= 0) {
            ai.chargeState = "none";
            ai.chargeCooldownSec = ai.archetype === "boss" ? 5.2 : 3.2;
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

      // Steering by archetype
      let baseVx: number;
      let baseVy: number;
      if (ai.preferredRange > 0 && dist < ai.preferredRange) {
        const strafeAngle = angle + Math.PI / 2;
        baseVx = Math.cos(strafeAngle) * ai.speed * 0.75;
        baseVy = Math.sin(strafeAngle) * ai.speed * 0.75;
      } else {
        baseVx = (dx / dist) * ai.speed;
        baseVy = (dy / dist) * ai.speed;
      }
      enemy.vel.setTo(baseVx + ai.knockbackVelX, baseVy + ai.knockbackVelY);

      // Push out of Amp Pillars and clamp to arena bounds
      resolveActorAgainstPillars(enemy, ai.radius, props);

      // Boss phase 2 minion summon at <= 50% HP
      if (ai.archetype === "boss" && !ai.bossSummonedMinions && health.hp <= health.maxHp * 0.5) {
        ai.bossSummonedMinions = true;
        this.scene.add(createEnemyEntity("rusher", enemy.pos.x - 55, enemy.pos.y));
        this.scene.add(createEnemyEntity("rusher", enemy.pos.x + 55, enemy.pos.y));
        this.scene.add(
          createFloatingTextEntity(enemy.pos.x, enemy.pos.y - 48, "STAGE CREW!", "#ef4444", 20),
        );
      }

      // Shooting archetypes
      if (ai.fireCooldownSec > 0) {
        ai.fireTimerSec -= dtSec;
        if (ai.fireTimerSec <= 0) {
          ai.fireTimerSec = ai.fireCooldownSec;
          if (ai.archetype === "shooter") {
            this.scene.add(
              createBulletEntity({
                x: enemy.pos.x,
                y: enemy.pos.y,
                angle,
                speed: 320,
                damage: 14,
                faction: "enemy",
              }),
            );
            this.state.addIntensity(0.06);
          } else if (ai.archetype === "spreader") {
            const offsets = [-0.26, 0, 0.26];
            for (const offset of offsets) {
              this.scene.add(
                createBulletEntity({
                  x: enemy.pos.x,
                  y: enemy.pos.y,
                  angle: angle + offset,
                  speed: 270,
                  damage: 12,
                  faction: "enemy",
                }),
              );
            }
            this.state.addIntensity(0.1);
          } else if (ai.archetype === "boss") {
            ai.bossPatternIndex = (ai.bossPatternIndex + 1) % 2;
            if (ai.bossPatternIndex === 0) {
              // Radial 10-bullet spiral burst
              const count = 10;
              for (let i = 0; i < count; i += 1) {
                const a = angle + (i / count) * Math.PI * 2;
                this.scene.add(
                  createBulletEntity({
                    x: enemy.pos.x,
                    y: enemy.pos.y,
                    angle: a,
                    speed: 245,
                    damage: 15,
                    faction: "enemy",
                  }),
                );
              }
            } else {
              // Heavy 5-shot aimed fan
              const offsets = [-0.42, -0.21, 0, 0.21, 0.42];
              for (const offset of offsets) {
                this.scene.add(
                  createBulletEntity({
                    x: enemy.pos.x,
                    y: enemy.pos.y,
                    angle: angle + offset,
                    speed: 315,
                    damage: 16,
                    faction: "enemy",
                  }),
                );
              }
            }
            this.state.addIntensity(0.16);
          }
        }
      }
    }
  }
}
