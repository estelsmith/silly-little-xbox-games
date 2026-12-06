import { Actor, Component, Label, type Entity } from "excalibur";

/**
 * Attached to pooled Riff & Reload entities so they can be parked in free-lists
 * without triggering Excalibur's kill/removeEntity/scene.add churn.
 */
export class PoolableComponent extends Component {
  inPool = false;

  constructor(readonly releaseToPool: () => void) {
    super();
  }
}

function isEntityInPool(entity: Entity): boolean {
  if (!entity.has(PoolableComponent)) {
    return false;
  }
  return entity.get(PoolableComponent).inPool;
}

export function isLiveActor(entity: Entity): entity is Actor {
  return entity instanceof Actor && !entity.isKilled && !isEntityInPool(entity);
}

export function isLiveLabel(entity: Entity): entity is Label {
  return entity instanceof Label && !entity.isKilled && !isEntityInPool(entity);
}

/**
 * Returns a pooled entity to its free-list if managed by a pool,
 * or falls back cleanly to `entity.kill()` for standalone entities/tests.
 */
export function releaseEntity(entity: Entity): void {
  if (entity.has(PoolableComponent)) {
    const poolable = entity.get(PoolableComponent);
    if (!poolable.inPool) {
      poolable.releaseToPool();
    }
    return;
  }
  if (!entity.isKilled) {
    entity.kill();
  }
}
