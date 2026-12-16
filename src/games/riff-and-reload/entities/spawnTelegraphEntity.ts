import { Actor, Circle, CollisionType, Color, vec } from "excalibur";
import { SpawnTelegraphComponent } from "../components/spawnTelegraphComponent.ts";
import { ENEMY_STATS, type EnemyArchetype } from "../config.ts";

const telegraphGraphicCache = new Map<EnemyArchetype, Circle>();

export function clearSpawnTelegraphGraphicCache(): void {
  telegraphGraphicCache.clear();
}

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

export function configureSpawnTelegraphEntity(
  indicator: Actor,
  archetype: EnemyArchetype,
  x: number,
  y: number,
): void {
  indicator.pos.setTo(x, y);
  indicator.vel.setTo(0, 0);
  indicator.scale.setTo(1, 1);
  indicator.graphics.opacity = 1;
  const nextGraphic = getTelegraphGraphic(archetype);
  if (indicator.graphics.current !== nextGraphic) {
    indicator.graphics.use(nextGraphic);
  }
  indicator.graphics.isVisible = true;
  indicator.get(SpawnTelegraphComponent).reset(archetype);
}

export function createSpawnTelegraphEntity(archetype: EnemyArchetype, x: number, y: number): Actor {
  const indicator = new Actor({
    pos: vec(x, y),
    z: 12,
    collisionType: CollisionType.PreventCollision,
  });

  indicator.addComponent(new SpawnTelegraphComponent(archetype));
  configureSpawnTelegraphEntity(indicator, archetype, x, y);
  return indicator;
}
