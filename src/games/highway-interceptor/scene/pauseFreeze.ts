import type { Actor } from "excalibur";
import { isLiveActor } from "../components/poolableComponent.ts";

export interface SavedMotion {
  readonly vx: number;
  readonly vy: number;
  readonly angularVelocity: number;
}

export function freezeActors(
  actors: readonly Actor[],
  existing: Map<Actor, SavedMotion> = new Map<Actor, SavedMotion>(),
): Map<Actor, SavedMotion> {
  for (const actor of actors) {
    if (existing.has(actor) || !isLiveActor(actor)) {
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

export function unfreezeActors(saved: Map<Actor, SavedMotion>): void {
  for (const [actor, motion] of saved) {
    if (isLiveActor(actor)) {
      actor.vel.setTo(motion.vx, motion.vy);
      actor.angularVelocity = motion.angularVelocity;
    }
  }
  saved.clear();
}
