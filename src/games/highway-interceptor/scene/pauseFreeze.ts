import { Vector, type Actor } from "excalibur";

export interface SavedMotion {
  readonly vel: Vector;
  readonly angularVelocity: number;
}

export function freezeActors(
  actors: readonly Actor[],
  existing: Map<Actor, SavedMotion> = new Map<Actor, SavedMotion>(),
): Map<Actor, SavedMotion> {
  for (const actor of actors) {
    if (existing.has(actor)) {
      continue;
    }
    if (actor.vel.x !== 0 || actor.vel.y !== 0 || actor.angularVelocity !== 0) {
      existing.set(actor, {
        vel: actor.vel.clone(),
        angularVelocity: actor.angularVelocity,
      });
      actor.vel = Vector.Zero.clone();
      actor.angularVelocity = 0;
    }
  }
  return existing;
}

export function unfreezeActors(saved: Map<Actor, SavedMotion>): void {
  for (const [actor, motion] of saved) {
    if (!actor.isKilled) {
      actor.vel = motion.vel.clone();
      actor.angularVelocity = motion.angularVelocity;
    }
  }
  saved.clear();
}
