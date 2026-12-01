import { Actor, Circle, Color, GraphicsGroup, Polygon, vec } from "excalibur";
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

  const body = new Circle({
    radius: stats.radius,
    color: Color.fromHex(stats.colorHex),
    strokeColor: Color.fromHex("#ffffff"),
    lineWidth: 2.5,
  });

  const pointerScale = Math.max(1, stats.radius / 16);
  const tipLength = 9 * pointerScale;
  const halfHeight = 5 * pointerScale;
  const facingIndicator = new Polygon({
    points: [vec(0, 0), vec(tipLength, halfHeight), vec(0, halfHeight * 2)],
    color: Color.fromHex("#ffffff"),
  });

  enemy.graphics.use(
    new GraphicsGroup({
      useAnchor: false,
      members: [
        { graphic: body, offset: vec(-body.width / 2, -body.height / 2) },
        {
          graphic: facingIndicator,
          offset: vec(stats.radius - 1, -facingIndicator.height / 2),
        },
      ],
    }),
  );

  enemy.addComponent(new HealthComponent(stats.hp));
  enemy.addComponent(new EnemyComponent(archetype));

  return enemy;
}
