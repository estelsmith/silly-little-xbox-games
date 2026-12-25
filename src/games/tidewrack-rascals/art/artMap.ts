import {
  type AnimalPose,
  type ArtId,
  type DuelTarget,
  NAV_COLS,
  type PlacedPart,
  type Pull,
  type RivalId,
  type Shot,
  type SpeciesId,
  type Walker,
} from "../contracts.ts";
import type { ExtraArtId } from "./artRegistry.ts";
import { type GunKind, gunPivot } from "./partArt.ts";

const CRACKED_BELOW = 0.6;
const STEPS_PER_SEC = 7;
const PULL_KEY: Readonly<Record<Pull, "0" | "1">> = { 0: "0", 1: "1" };

export function partArtId(part: PlacedPart, maxHp: number): ArtId {
  if (part.holed || part.wrecked) return `part/${part.kind}/wrecked`;
  return `part/${part.kind}/${part.hp < maxHp * CRACKED_BELOW ? "cracked" : "whole"}`;
}

export function animalArtId(
  species: SpeciesId,
  walker: Walker,
  working: boolean,
  dizzy: boolean,
  pull: Pull,
  walkClockSec: number,
): ArtId {
  return `animal/${species}/${animalPose(walker, working, dizzy, walkClockSec)}/${PULL_KEY[pull]}`;
}

/** The captain's own otter, in the newspaper hat. Same poses, sizes and rules as `animalArtId`. */
export function captainArtId(
  walker: Walker,
  working: boolean,
  dizzy: boolean,
  pull: Pull,
  walkClockSec: number,
): ExtraArtId {
  return `captain/${animalPose(walker, working, dizzy, walkClockSec)}/${PULL_KEY[pull]}`;
}

export function rivalArtId(
  rival: RivalId,
  moving: boolean,
  hurt: boolean,
  walkClockSec: number,
): ArtId {
  if (hurt) return `rival/${rival}/hit`;
  return `rival/${rival}/${moving && isStepFrame(walkClockSec) ? "step" : "stand"}`;
}

/** Hester's wrens have no raft of their own: their hull is her mill. */
export function duelTargetArtId(target: DuelTarget, rival: RivalId): ArtId {
  const broken = target.hp <= 0;
  switch (target.kind) {
    case "hull":
      return rival === "wrens" ? "hull/mill" : `hull/${rival}`;
    case "gun":
      return broken ? "hull/gunBroken" : "hull/gun";
    case "stilt":
      return broken ? "hull/stiltBroken" : "hull/stilt";
    case "winchPin":
      return broken ? "hull/pinBroken" : "hull/pin";
  }
}

export function shotArtId(shot: Shot): ArtId {
  return shot.kind === "barrel" ? "prop/ciderBarrel" : `prop/${shot.kind}`;
}

export interface GunRig {
  readonly baseId: ExtraArtId;
  /** Drawn level, pointing right, anchored on its pivot: rotate the actor by minus the aim. */
  readonly barrelId: ExtraArtId;
  /** Pivot from the part's bottom-left corner, raft-local px, y negative upwards. */
  readonly pivotX: number;
  readonly pivotY: number;
}

const RIGS: Readonly<Record<GunKind, GunRig>> = {
  lobber: rig("lobber"),
  doubleBass: rig("doubleBass"),
};

/**
 * Base and barrel pieces for a gun somebody is aiming. Everywhere else `partArtId` is complete by
 * itself, resting barrel included. Null for anything that is not a working gun.
 */
export function gunRig(part: PlacedPart): GunRig | null {
  if (part.wrecked) return null;
  return part.kind === "lobber" || part.kind === "doubleBass" ? RIGS[part.kind] : null;
}

function rig(kind: GunKind): GunRig {
  const pivot = gunPivot(kind);
  return {
    baseId: `gun/${kind}/base`,
    barrelId: `gun/${kind}/barrel`,
    pivotX: pivot.x,
    pivotY: pivot.y,
  };
}

function animalPose(
  walker: Walker,
  working: boolean,
  dizzy: boolean,
  walkClockSec: number,
): AnimalPose {
  if (dizzy) return "dizzy";
  if (walker.popSec > 0) return "climb";
  if (walker.nextCell >= 0) {
    const climbing = Math.floor(walker.cell / NAV_COLS) !== Math.floor(walker.nextCell / NAV_COLS);
    if (climbing) return "climb";
    return isStepFrame(walkClockSec) ? "step" : "stand";
  }
  return working ? "work" : "stand";
}

function isStepFrame(clockSec: number): boolean {
  return Math.floor(clockSec * STEPS_PER_SEC) % 2 === 1;
}
