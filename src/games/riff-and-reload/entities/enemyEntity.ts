import { Actor, Circle, Color, vec } from "excalibur";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { ENEMY_STATS, type EnemyArchetype } from "../config.ts";

export function createEnemyEntity(archetype: EnemyArchetype, x: number, y: number): Actor {
  const stats = ENEMY_STATS[archetype];

  const enemy = new Actor({
    pos: vec(x, y),
    width: stats.radius * 2,
    height: stats.radius * 2,
    z: 15,
  });

  enemy.graphics.use(
    new Circle({
      radius: stats.radius,
      color: Color.fromHex(stats.colorHex),
      strokeColor: Color.fromHex("#ffffff"),
      lineWidth: 2.5,
    }),
  );

  enemy.addComponent(new HealthComponent(stats.hp));
  enemy.addComponent(new EnemyComponent(archetype));

  return enemy;
}
