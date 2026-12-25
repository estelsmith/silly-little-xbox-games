/** Arc maths shared by crew aim, the aiming guide and tests. */
import { AIM_MAX_DEG, AIM_MIN_DEG, GRAVITY, LAUNCH_SPEED } from "../config.ts";
import { CELL } from "../contracts.ts";
import type { PlacedPart, Point, RaftFrame } from "../contracts.ts";
import { raftToWorld } from "./raft.ts";

const DEG = Math.PI / 180;

/** Low-arc launch angle that passes through a point `dx` ahead and `riseUp` above, or null. */
export function solveLaunchDeg(dx: number, riseUp: number): number | null {
  if (dx <= 0) {
    return null;
  }
  const speedSq = LAUNCH_SPEED * LAUNCH_SPEED;
  const root = speedSq * speedSq - GRAVITY * (GRAVITY * dx * dx + 2 * riseUp * speedSq);
  return root < 0 ? null : Math.atan2(speedSq - Math.sqrt(root), GRAVITY * dx) / DEG;
}

export function flightSeconds(dx: number, launchDeg: number): number {
  return dx / (LAUNCH_SPEED * Math.cos(launchDeg * DEG));
}

export function clampAim(deg: number): number {
  return Math.min(AIM_MAX_DEG, Math.max(AIM_MIN_DEG, deg));
}

const MUZZLE_HEIGHT = 0.7;

/** Shots leave from the top right corner of the gun. */
export function gunMuzzle(frame: Readonly<RaftFrame>, gun: PlacedPart, out: Point): Point {
  const width = gun.kind === "doubleBass" ? 2 : 1;
  return raftToWorld(frame, (gun.col + width - 0.1) * CELL, -(gun.row + MUZZLE_HEIGHT) * CELL, out);
}
