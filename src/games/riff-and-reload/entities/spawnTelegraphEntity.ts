import { Actor, Circle, Color, vec } from "excalibur";
import { SpawnTelegraphComponent } from "../components/spawnTelegraphComponent.ts";
import { ENEMY_STATS, type EnemyArchetype } from "../config.ts";

export function createSpawnTelegraphEntity(
  archetype: EnemyArchetype,
  x: number,
  y: number,
): Actor {
  const stats = ENEMY_STATS[archetype];
  const indicator = new Actor({
    pos: vec(x, y),
    width: 40,
    height: 40,
    z: 12,
  });

  indicator.graphics.use(
    new Circle({
      radius: 18,
      color: Color.Transparent,
      strokeColor: Color.fromHex(stats.colorHex),
      lineWidth: 4,
    }),
  );

  indicator.addComponent(new SpawnTelegraphComponent(archetype));
  return indicator;
}
