import { Actor, Component, Label, type Entity } from "excalibur";

/**
 * Attached to pooled Excalibur entities so they can be parked in free-lists
 * without triggering per-frame `new Actor()` / `.kill()` GC churn.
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

export interface SavedMotion {
  readonly vx: number;
  readonly vy: number;
  readonly angularVelocity: number;
}

/**
 * Freezes linear and angular velocity on live actors without clobbering already-saved
 * velocities if called repeatedly while paused.
 */
export function freezeActors(
  actors: readonly Actor[],
  existing: Map<Actor, SavedMotion> = new Map<Actor, SavedMotion>(),
): Map<Actor, SavedMotion> {
  for (const actor of actors) {
    if (!isLiveActor(actor) || existing.has(actor)) {
      continue;
    }
    if (actor.vel.x !== 0 || actor.vel.y !== 0 || actor.angularVelocity !== 0) {
      existing.set(actor, {
        vx: actor.vel.x,
        vy: actor.vel.y,
        angularVelocity: actor.angularVelocity,
      });
      actor.vel.setTo(0, 0);
      actor.angularVelocity = 0;
    }
  }
  return existing;
}

/**
 * Restores previously frozen velocities onto actors that are still live (ignoring
 * any entities killed or returned to a pool while paused) and clears the map.
 */
export function unfreezeActors(saved: Map<Actor, SavedMotion>): void {
  for (const [actor, motion] of saved) {
    if (isLiveActor(actor)) {
      actor.vel.setTo(motion.vx, motion.vy);
      actor.angularVelocity = motion.angularVelocity;
    }
  }
  saved.clear();
}
