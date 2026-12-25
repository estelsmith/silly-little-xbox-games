import type { Actor } from "excalibur";
import { animalArtId, captainArtId, rivalArtId } from "../art/artMap.ts";
import { useArt } from "../art/artRegistry.ts";
import { NAV_COLS, type Pull, type RivalId, type SpeciesId, type Walker } from "../contracts.ts";
import { createWalker } from "../simulation/nav.ts";
import type { SpritePool } from "./entityPools.ts";

const STRIDE_PER_SEC = 7;
/** The captain wears a hat, so counts as a sixth species here. */
const WHO: Readonly<Record<SpeciesId | "captain", number>> = {
  otter: 0,
  puffin: 1,
  crab: 2,
  toad: 3,
  hedgehog: 4,
  captain: 5,
};
const RIVALS: Readonly<Record<RivalId, number>> = { gulls: 6, stoats: 7, hushmoths: 8, wrens: 9 };

/** 0 still, 1 level, 2 climbing, 3 hopping. */
function gait(walker: Walker): number {
  if (walker.popSec > 0) {
    return 3;
  }
  if (walker.nextCell < 0) {
    return 0;
  }
  const level = Math.floor(walker.cell / NAV_COLS) === Math.floor(walker.nextCell / NAV_COLS);
  return level ? 1 : 2;
}

/** Takes the pool's next sprite and dresses it. The art id is only built when the pose changes. */
export function nextAnimal(
  pool: SpritePool,
  who: SpeciesId | "captain",
  walker: Walker,
  working: boolean,
  dizzy: boolean,
  pull: Pull,
  clockSec: number,
): Actor | null {
  const actor = pool.next();
  if (!actor) {
    return null;
  }
  const stride = Math.floor(clockSec * STRIDE_PER_SEC) % 2;
  const pose = (gait(walker) * 2 + stride) * 4 + (dizzy ? 2 : 0) + (working ? 1 : 0);
  if (pool.isStale((WHO[who] * 64 + pose) * 2 + pull)) {
    useArt(
      actor,
      who === "captain"
        ? captainArtId(walker, working, dizzy, pull, clockSec)
        : animalArtId(who, walker, working, dizzy, pull, clockSec),
    );
  }
  return actor;
}

export function nextRival(
  pool: SpritePool,
  rival: RivalId,
  moving: boolean,
  hurt: boolean,
  clockSec: number,
): Actor | null {
  const actor = pool.next();
  if (!actor) {
    return null;
  }
  const stride = Math.floor(clockSec * STRIDE_PER_SEC) % 2;
  const pose = (hurt ? 4 : 0) + (moving ? 2 : 0) + stride;
  if (pool.isStale((RIVALS[rival] * 64 + pose) * 2)) {
    useArt(actor, rivalArtId(rival, moving, hurt, clockSec));
  }
  return actor;
}

const scratch = createWalker(0);

/** A walker for animals that are not on the raft's grid. Shared: use it at once. */
export function striding(moving: boolean, airborne: boolean): Walker {
  scratch.nextCell = moving ? 1 : -1;
  scratch.popSec = airborne ? 1 : 0;
  return scratch;
}

const LADLE_REACH = 34;

/** Swings the captain's ladle about his paw. `swing` runs from 0 (raised) to 1 (landed). */
export function poseLadle(
  ladle: Actor,
  pawX: number,
  pawY: number,
  facing: 1 | -1,
  swing: number,
  scale: number,
): void {
  const lift = -1.5 + 2 * Math.min(1, Math.max(0, swing));
  const reach = LADLE_REACH * scale;
  ladle.pos.setTo(pawX + Math.cos(lift) * reach * facing, pawY + Math.sin(lift) * reach);
  ladle.scale.setTo(scale, scale);
  ladle.graphics.flipHorizontal = facing < 0;
  ladle.rotation = lift * facing;
}
