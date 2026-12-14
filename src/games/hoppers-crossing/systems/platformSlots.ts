import { Actor } from "excalibur";
import { LaneObjectComponent } from "../components/laneObjectComponent.ts";
import {
  BOARD_EDGE_MARGIN_PX,
  BOARD_LEFT_X,
  BOARD_RIGHT_X,
  RIVER_PLATFORM_GRACE_PX,
  TILE_WIDTH,
} from "../config.ts";
import { wrapLaneX } from "./laneMotionSystem.ts";

const PLATFORM_SLOT_TARGET_WIDTH = 54;
const CROC_HEAD_RATIO = 0.32;

export interface PlatformSlotTarget {
  readonly platform: Actor;
  readonly slotIndex: number;
  readonly localOffsetX: number;
  readonly predictedWorldX: number;
}

export function isLocalXOnCrocDangerHead(
  localX: number,
  crocWidth: number,
  direction: -1 | 1,
): boolean {
  const halfW = crocWidth * 0.5;
  const headLength = crocWidth * CROC_HEAD_RATIO;
  if (direction > 0) {
    const headStart = halfW - headLength;
    return localX >= headStart - 4 && localX <= halfW + 4;
  }
  const headEnd = -halfW + headLength;
  return localX <= headEnd + 4 && localX >= -halfW - 4;
}

/**
 * Returns the number of discrete frog-sized landing squares on a river platform:
 * - 2-turtle raft -> 2 slots (dead center on each turtle shell)
 * - 3-turtle raft -> 3 slots (dead center on each turtle shell)
 * - logs & crocodiles -> evenly divided ~54px squares matching frog/turtle scale
 */
export function getPlatformSlotCount(comp: LaneObjectComponent): number {
  if (comp.category === "turtle") {
    return comp.platformKind === "turtles_3" ? 3 : 2;
  }
  if (comp.category === "croc") {
    return Math.max(3, Math.round(comp.width / PLATFORM_SLOT_TARGET_WIDTH));
  }
  return Math.max(2, Math.round(comp.width / PLATFORM_SLOT_TARGET_WIDTH));
}

export function getPlatformSlotLocalX(comp: LaneObjectComponent, slotIndex: number): number {
  const count = getPlatformSlotCount(comp);
  const clamped = Math.max(0, Math.min(count - 1, Math.floor(slotIndex)));
  const slotWidth = comp.width / count;
  return -comp.width * 0.5 + slotWidth * (clamped + 0.5);
}

export function getNearestPlatformSlotIndex(
  comp: LaneObjectComponent,
  localX: number,
  avoidCrocHead = false,
): number {
  const count = getPlatformSlotCount(comp);
  const slotWidth = comp.width / count;
  let bestIdx = Math.max(
    0,
    Math.min(count - 1, Math.floor((localX + comp.width * 0.5) / slotWidth)),
  );

  // Never let landing snap pull a safe crocodile-back jump into open snapping jaws
  if (avoidCrocHead && comp.category === "croc" && comp.jawsOpen) {
    const candidateLocalX = getPlatformSlotLocalX(comp, bestIdx);
    if (
      isLocalXOnCrocDangerHead(candidateLocalX, comp.width, comp.direction) &&
      !isLocalXOnCrocDangerHead(localX, comp.width, comp.direction)
    ) {
      bestIdx = comp.direction > 0 ? Math.max(0, bestIdx - 1) : Math.min(count - 1, bestIdx + 1);
    }
  }

  return bestIdx;
}

/**
 * Finds the best discrete slot on a safe moving platform (log, turtle group, or crocodile)
 * that will be under `worldX` after `lookaheadSec`.
 */
export function findPlatformLandingSlot(
  worldX: number,
  targetRow: number,
  laneActors: readonly Actor[],
  lookaheadSec: number,
): PlatformSlotTarget | null {
  const minX = BOARD_LEFT_X + BOARD_EDGE_MARGIN_PX;
  const maxX = BOARD_RIGHT_X - BOARD_EDGE_MARGIN_PX;
  let best: PlatformSlotTarget | null = null;
  let bestDist = Number.POSITIVE_INFINITY;

  for (const actor of laneActors) {
    if (actor.isKilled || !actor.has(LaneObjectComponent)) continue;
    const comp = actor.get(LaneObjectComponent);
    if (!comp.active || comp.row !== targetRow || !comp.isSafePlatform()) continue;

    const predictedCenterX =
      lookaheadSec > 0
        ? wrapLaneX(
            actor.pos.x + comp.velocityX * lookaheadSec,
            comp.direction,
            comp.width,
            comp.wrapSpan,
          )
        : actor.pos.x;

    const halfReach = comp.width * 0.5 + RIVER_PLATFORM_GRACE_PX;
    const localX = worldX - predictedCenterX;
    if (Math.abs(localX) > halfReach) {
      continue;
    }

    const slotIndex = getNearestPlatformSlotIndex(comp, localX, true);
    let localOffsetX = getPlatformSlotLocalX(comp, slotIndex);
    let predictedWorldX = predictedCenterX + localOffsetX;
    if (predictedWorldX < minX || predictedWorldX > maxX) {
      predictedWorldX = Math.max(minX, Math.min(maxX, predictedWorldX));
      localOffsetX = predictedWorldX - predictedCenterX;
      if (Math.abs(localOffsetX) > comp.width * 0.5) {
        continue;
      }
      if (
        comp.category === "croc" &&
        comp.jawsOpen &&
        isLocalXOnCrocDangerHead(localOffsetX, comp.width, comp.direction)
      ) {
        continue;
      }
    }

    const dist = Math.abs(worldX - predictedWorldX);
    if (dist < bestDist) {
      bestDist = dist;
      best = {
        platform: actor,
        slotIndex,
        localOffsetX,
        predictedWorldX,
      };
    }
  }

  return best;
}

/**
 * Resolves a left (-1) or right (+1) hop on a river row:
 * - If currently on a platform and an adjacent slot exists in that direction, hops cleanly
 *   into that exact slot while tracking the platform's velocity.
 * - If stepping past the end of the platform, checks if another platform is adjacent there;
 *   otherwise returns null so the frog hops off into the water by one tile width.
 */
export function findHorizontalPlatformHopSlot(
  worldX: number,
  row: number,
  dx: -1 | 1,
  laneActors: readonly Actor[],
  lookaheadSec: number,
): PlatformSlotTarget | null {
  const current = findPlatformLandingSlot(worldX, row, laneActors, 0);
  if (current) {
    const comp = current.platform.get(LaneObjectComponent);
    const slotCount = getPlatformSlotCount(comp);
    const nextSlot = current.slotIndex + dx;
    if (nextSlot >= 0 && nextSlot < slotCount) {
      const localOffsetX = getPlatformSlotLocalX(comp, nextSlot);
      const predictedCenterX = wrapLaneX(
        current.platform.pos.x + comp.velocityX * lookaheadSec,
        comp.direction,
        comp.width,
        comp.wrapSpan,
      );
      const predictedWorldX = predictedCenterX + localOffsetX;
      const minX = BOARD_LEFT_X + BOARD_EDGE_MARGIN_PX;
      const maxX = BOARD_RIGHT_X - BOARD_EDGE_MARGIN_PX;
      if (predictedWorldX >= minX && predictedWorldX <= maxX) {
        return {
          platform: current.platform,
          slotIndex: nextSlot,
          localOffsetX,
          predictedWorldX,
        };
      }
    }
  }

  const fallbackX = Math.max(
    BOARD_LEFT_X + BOARD_EDGE_MARGIN_PX + 8,
    Math.min(BOARD_RIGHT_X - BOARD_EDGE_MARGIN_PX - 8, worldX + dx * TILE_WIDTH),
  );
  return findPlatformLandingSlot(fallbackX, row, laneActors, lookaheadSec);
}
