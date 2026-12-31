import {
  Actor,
  Component,
  CoordPlane,
  Label,
  PointerComponent,
  type Entity,
  type Scene,
} from "excalibur";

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

/** Returns a live pooled entity to its free-list, and leaves every other entity alone. */
export function parkPooledEntity(entity: Entity): void {
  if (!entity.isKilled && entity.has(PoolableComponent)) {
    releaseEntity(entity);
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
  actors: readonly Entity[],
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

/**
 * Detaches cached named graphics from all non-`Label` actors so module-level
 * bitmap caches can be reclaimed on deactivation without disturbing `Label` text.
 */
export function detachNonLabelGraphics(entities: readonly Entity[]): void {
  for (const entity of entities) {
    if (entity instanceof Actor && !(entity instanceof Label)) {
      const names = [...entity.graphics.getNames()];
      for (const name of names) {
        entity.graphics.remove(name);
      }
    }
  }
}

/**
 * Forces every Excalibur `Query` on a scene's `World` to rebuild its cached
 * `_entities` snapshot immediately (e.g., right after `scene.clear(false)`)
 * so stale removed entities do not stay pinned in RAM while the scene is inactive.
 */
export function flushSceneQueries(scene: Scene): number {
  let refreshed = 0;
  const manager = scene.world.queryManager as unknown as {
    readonly _queries?: ReadonlyMap<string, { readonly entities: readonly Entity[] }>;
  };
  if (manager._queries) {
    for (const query of manager._queries.values()) {
      refreshed += query.entities.length;
    }
  }
  for (const system of scene.world.systemManager.systems) {
    const maybeQuery = (
      system as unknown as { readonly query?: { readonly entities: readonly Entity[] } }
    ).query;
    if (maybeQuery) {
      refreshed += maybeQuery.entities.length;
    }
  }
  return refreshed;
}

export interface OptimizeStaticActorOptions {
  readonly keepPointer?: boolean;
  readonly staticMotion?: boolean;
  readonly forceOnScreen?: boolean;
  readonly screenSpace?: boolean;
}

/**
 * Strips unnecessary per-frame Excalibur system participation (`PointerSystem`,
 * `MotionSystem`, `OffscreenSystem`) from static HUD or non-interactive actors.
 */
export function optimizeStaticActor(actor: Actor, options: OptimizeStaticActorOptions = {}): void {
  if (!options.keepPointer) {
    actor.removeComponent(PointerComponent, true);
  }
  if (options.staticMotion !== false) {
    actor.addTag("ex.is_sleeping");
  }
  if (options.forceOnScreen !== false) {
    actor.graphics.forceOnScreen = true;
  }
  if (options.screenSpace) {
    actor.transform.coordPlane = CoordPlane.Screen;
  }
}

/**
 * Picks the lowest-remaining-lifetime live (`!isKilled`) slot from a fixed pool
 * when no free slot is available, preventing round-robin eviction of fresh VFX.
 */
export function findOldestLivePoolActor(
  actors: readonly Actor[],
  getRemainingSec: (actor: Actor) => number,
): Actor | null {
  let oldest: Actor | null = null;
  let minRemaining = Number.POSITIVE_INFINITY;
  for (const slot of actors) {
    if (slot.isKilled) {
      continue;
    }
    const remaining = getRemainingSec(slot);
    if (remaining < minRemaining) {
      minRemaining = remaining;
      oldest = slot;
    }
  }
  return oldest;
}
