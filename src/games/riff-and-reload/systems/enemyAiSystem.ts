import { Actor, System, SystemType, vec, type Query, type Scene, type World } from "excalibur";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import { ARENA_HEIGHT, ARENA_MARGIN, ARENA_WIDTH } from "../config.ts";
import { createBulletEntity } from "../entities/bulletEntity.ts";
import type { MatchState } from "../state/matchState.ts";

export class EnemyAiSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly enemyQuery: Query<typeof EnemyComponent | typeof HealthComponent>;
  private readonly playerQuery: Query<typeof WeaponComponent | typeof HealthComponent>;

  constructor(
    world: World,
    private readonly scene: Scene,
    private readonly state: MatchState,
  ) {
    super();
    this.enemyQuery = world.query([EnemyComponent, HealthComponent]);
    this.playerQuery = world.query([WeaponComponent, HealthComponent]);
  }

  override onUpdate(elapsedMs: number): void {
    if (this.state.isSimulationHalted) {
      return;
    }

    const firstPlayer = this.playerQuery.entities[0];
    if (!(firstPlayer instanceof Actor)) {
      return;
    }
    const player = firstPlayer;

    const dtSec = elapsedMs / 1000;

    for (const entity of this.enemyQuery.entities) {
      if (!(entity instanceof Actor)) {
        continue;
      }
      const enemy = entity;
      const ai = entity.get(EnemyComponent);
      const health = entity.get(HealthComponent);
      health.tickTimers(dtSec);

      // Brief flash on hit
      enemy.graphics.opacity = health.hitFlashTimerSec > 0 ? 0.55 : 1;

      const dx = player.pos.x - enemy.pos.x;
      const dy = player.pos.y - enemy.pos.y;
      const dist = Math.hypot(dx, dy) || 1;
      const angle = Math.atan2(dy, dx);
      enemy.rotation = angle;

      // Steering by archetype
      if (ai.preferredRange > 0 && dist < ai.preferredRange) {
        // Strafe around player at preferred firing range
        const strafeAngle = angle + Math.PI / 2;
        enemy.vel = vec(
          Math.cos(strafeAngle) * ai.speed * 0.75,
          Math.sin(strafeAngle) * ai.speed * 0.75,
        );
      } else {
        enemy.vel = vec((dx / dist) * ai.speed, (dy / dist) * ai.speed);
      }

      // Clamp to arena bounds so strafing enemies cannot walk off-screen
      const minX = ARENA_MARGIN + ai.radius;
      const maxX = ARENA_WIDTH - ARENA_MARGIN - ai.radius;
      const minY = ARENA_MARGIN + ai.radius;
      const maxY = ARENA_HEIGHT - ARENA_MARGIN - ai.radius;
      enemy.pos.x = Math.max(minX, Math.min(maxX, enemy.pos.x));
      enemy.pos.y = Math.max(minY, Math.min(maxY, enemy.pos.y));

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
          }
        }
      }
    }
  }
}
