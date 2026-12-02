import { Actor, Circle, Color, vec } from "excalibur";
import { SpawnTelegraphComponent } from "../components/spawnTelegraphComponent.ts";
import { ENEMY_STATS, type EnemyArchetype } from "../config.ts";

const telegraphGraphicCache = new Map<EnemyArchetype, Circle>();

function getTelegraphGraphic(archetype: EnemyArchetype): Circle {
  let graphic = telegraphGraphicCache.get(archetype);
  if (!graphic) {
    const stats = ENEMY_STATS[archetype];
    graphic = new Circle({
      radius: 18,
      color: Color.Transparent,
      strokeColor: Color.fromHex(stats.colorHex),
      lineWidth: 4,
    });
    telegraphGraphicCache.set(archetype, graphic);
  }
  return graphic;
}

export function createSpawnTelegraphEntity(archetype: EnemyArchetype, x: number, y: number): Actor {
  const indicator = new Actor({
    pos: vec(x, y),
    width: 40,
    height: 40,
    z: 12,
  });

  indicator.graphics.use(getTelegraphGraphic(archetype));

  indicator.addComponent(new SpawnTelegraphComponent(archetype));
  return indicator;
}
