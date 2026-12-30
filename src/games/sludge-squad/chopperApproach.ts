import type { CircleCollisionResult } from "./worldData.ts";

export interface ChopperPose {
  /** Offset from the pad centre, in metres; `y` is the height of the skids above the pad. */
  x: number;
  y: number;
  z: number;
  pitch: number;
  yaw: number;
  roll: number;
  /** Strength of the landing beam, 0 once the chopper is down. */
  beam: number;
}

const APPROACH_HEIGHT_M = 26;
/** Parked beside the pad centre with its open side door over it, so a boarding player stands at the door. */
const PARKED_Z = 3.4;
const PARKED_YAW = Math.PI / 2;
/** Fuselage and tail boom of the parked chopper around the pad centre, tail towards -x. */
export const CHOPPER_BODY = { x: -0.85, z: PARKED_Z, halfX: 6.15, halfZ: 1.65 } as const;
/** People are eased out from under it while the skids come down through this height range. */
const CLEARANCE_FROM_M = 4.4;
const CLEARANCE_DONE_M = 2.4;
/** More than the sweep covers in one step: anyone deeper in has just walked in from another side. */
const MAX_SWEEP_STEP_M = 0.3;

export function createChopperPose(): ChopperPose {
  return { x: 0, y: APPROACH_HEIGHT_M, z: PARKED_Z, pitch: 0, yaw: PARKED_YAW, roll: 0, beam: 1 };
}

function chopperHeight(progress: number): number {
  return APPROACH_HEIGHT_M * Math.pow(1 - Math.min(1, Math.max(0, progress)), 1.7);
}

/** How much of `CHOPPER_BODY` is solid: 0 while it is high up, 1 before the skids reach head height. */
export function chopperSolidity(progress: number): number {
  const t = (CLEARANCE_FROM_M - chopperHeight(progress)) / (CLEARANCE_FROM_M - CLEARANCE_DONE_M);
  return Math.min(1, Math.max(0, t));
}

/**
 * Keeps a circle (relative to the pad centre) out of the chopper. While it comes down, its near side
 * sweeps from the back to the front, so whoever stands below is walked out towards the open door.
 */
export function resolveCircleVsChopper(
  solidity: number,
  x: number,
  z: number,
  radius: number,
  out: CircleCollisionResult,
): CircleCollisionResult {
  const { halfX, halfZ } = CHOPPER_BODY;
  const back = CHOPPER_BODY.z + halfZ + radius;
  const front = back - (halfZ + radius) * 2 * solidity;
  const left = CHOPPER_BODY.x - halfX - radius;
  const right = CHOPPER_BODY.x + halfX + radius;
  out.x = x;
  out.z = z;
  out.collided = solidity > 0 && x > left && x < right && z > front && z < back;
  if (!out.collided) {
    return out;
  }
  const toFront = z - front;
  const nearest = Math.min(back - z, x - left, right - x);
  if (toFront <= nearest || (solidity < 1 && toFront < MAX_SWEEP_STEP_M)) {
    out.z = front;
  } else if (nearest === back - z) {
    out.z = back;
  } else {
    out.x = nearest === x - left ? left : right;
  }
  return out;
}

/**
 * Rescue chopper flight path. `progress` runs from 0 (inbound) to 1 (ready to board); at 1 the skids
 * rest on the pad and nothing moves but the rotors.
 */
export function writeChopperPose(progress: number, timeSec: number, out: ChopperPose): ChopperPose {
  const left = 1 - Math.min(1, Math.max(0, progress));
  const height = chopperHeight(progress);
  // Hover sway dies out over the last five metres
  const sway = Math.min(1, height / 5);
  out.x = Math.sin(timeSec * 0.75) * (0.45 + left * 2.4) * sway;
  out.y = height + (0.5 + Math.sin(timeSec * 2.1) * 0.5) * 0.4 * sway;
  out.z = PARKED_Z + Math.cos(timeSec * 0.62) * (0.35 + left * 1.8) * sway;
  out.pitch = (0.045 + Math.sin(timeSec * 1.3) * 0.038) * sway;
  out.yaw = PARKED_YAW + Math.sin(timeSec * 0.5) * 0.08 * sway;
  out.roll = Math.cos(timeSec * 1.1) * 0.052 * sway;
  out.beam = Math.min(1, height / 12);
  return out;
}
