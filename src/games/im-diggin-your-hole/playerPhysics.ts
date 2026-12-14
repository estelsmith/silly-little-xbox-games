import type { InputSnapshot } from "../../shared/input.ts";
import {
  BEDROCK_DEPTH,
  DIG_HALF_EXTENT,
  MAX_FALL_SPEED,
  MAX_FLIGHT_HEIGHT,
  PIT_CARVE_MARGIN,
  PLAYER_AIR_CONTROL,
  PLAYER_GRAVITY,
  PLAYER_HEIGHT,
  PLAYER_JUMP_SPEED,
  PLAYER_RADIUS,
  PLAYER_WALK_SPEED,
  SHED_TERMINAL_POS,
  YARD_MAX_X,
  YARD_MAX_Z,
  YARD_MIN_X,
  YARD_MIN_Z,
  type JetpackTier,
} from "./config.ts";
import type { MutableVec3, VoxelWorld } from "./voxelWorld.ts";

export interface PlayerPhysicsState {
  playerX: number;
  playerY: number;
  playerZ: number;
  velX: number;
  velY: number;
  velZ: number;
  yaw: number;
  grounded: boolean;
  jetpackActive: boolean;
  airborneTime: number;
  walkPhase: number;
  battery: number;
}

const RING_HEIGHTS: readonly number[] = [0.42, 1.05, PLAYER_HEIGHT - 0.12];
const RING_PROBE_COUNT = 6;
const RING_OFFSETS_X = new Float32Array(RING_PROBE_COUNT);
const RING_OFFSETS_Z = new Float32Array(RING_PROBE_COUNT);
for (let a = 0; a < RING_PROBE_COUNT; a += 1) {
  const angle = (a * Math.PI) / 3;
  RING_OFFSETS_X[a] = Math.cos(angle) * PLAYER_RADIUS;
  RING_OFFSETS_Z[a] = Math.sin(angle) * PLAYER_RADIUS;
}

const PIT_WALL_LIMIT = DIG_HALF_EXTENT + PIT_CARVE_MARGIN - 0.05 - PLAYER_RADIUS;
const SHED_MIN_X = YARD_MIN_X;
const SHED_MAX_X = SHED_TERMINAL_POS.x - 0.55;
const SHED_MIN_Y = -1.0;
const SHED_MAX_Y = 3.6;
const SHED_MIN_Z = SHED_TERMINAL_POS.z - 2.2;
const SHED_MAX_Z = SHED_TERMINAL_POS.z + 2.2;
const SCRATCH_GRADIENT: MutableVec3 = { x: 0, y: -1, z: 0 };

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function applyHardBounds(state: PlayerPhysicsState, wasUnderground: boolean): boolean {
  let landedOnRoof = false;

  // Keep player inside the backyard fence perimeter
  state.playerX = clamp(state.playerX, YARD_MIN_X + PLAYER_RADIUS, YARD_MAX_X - PLAYER_RADIUS);
  state.playerZ = clamp(state.playerZ, YARD_MIN_Z + PLAYER_RADIUS, YARD_MAX_Z - PLAYER_RADIUS);

  // While underground below the surface lip, keep player horizontally bounded by the solid pit walls
  if (wasUnderground) {
    if (state.playerX < -PIT_WALL_LIMIT) {
      state.playerX = -PIT_WALL_LIMIT;
      if (state.velX < 0) state.velX = 0;
    } else if (state.playerX > PIT_WALL_LIMIT) {
      state.playerX = PIT_WALL_LIMIT;
      if (state.velX > 0) state.velX = 0;
    }
    if (state.playerZ < -PIT_WALL_LIMIT) {
      state.playerZ = -PIT_WALL_LIMIT;
      if (state.velZ < 0) state.velZ = 0;
    } else if (state.playerZ > PIT_WALL_LIMIT) {
      state.playerZ = PIT_WALL_LIMIT;
      if (state.velZ > 0) state.velZ = 0;
    }
  }

  // Bounded 3D AABB for the Backyard Shed on the West edge (minimum-penetration axis push-out)
  if (
    state.playerX >= SHED_MIN_X &&
    state.playerX < SHED_MAX_X &&
    state.playerY > SHED_MIN_Y &&
    state.playerY < SHED_MAX_Y &&
    state.playerZ > SHED_MIN_Z &&
    state.playerZ < SHED_MAX_Z
  ) {
    const penPosX = SHED_MAX_X - state.playerX;
    const penPosZ = SHED_MAX_Z - state.playerZ;
    const penNegZ = state.playerZ - SHED_MIN_Z;
    const penPosY = SHED_MAX_Y - state.playerY;

    if (penPosY <= penPosX && penPosY <= penPosZ && penPosY <= penNegZ) {
      state.playerY = SHED_MAX_Y;
      if (state.velY < 0) state.velY = 0;
      landedOnRoof = true;
    } else if (penPosZ <= penPosX && penPosZ <= penNegZ) {
      state.playerZ = SHED_MAX_Z;
      if (state.velZ < 0) state.velZ = 0;
    } else if (penNegZ <= penPosX) {
      state.playerZ = SHED_MIN_Z;
      if (state.velZ > 0) state.velZ = 0;
    } else {
      state.playerX = SHED_MAX_X;
      if (state.velX < 0) state.velX = 0;
    }
  }

  // Keep player above absolute bedrock floor and below the cloud ceiling
  if (state.playerY < -BEDROCK_DEPTH + 0.15) {
    state.playerY = -BEDROCK_DEPTH + 0.15;
    if (state.velY < 0) state.velY = 0;
  } else if (state.playerY > MAX_FLIGHT_HEIGHT) {
    state.playerY = MAX_FLIGHT_HEIGHT;
    if (state.velY > 0) state.velY = 0;
  }

  return landedOnRoof;
}

function resolvePlayerCollision(
  state: PlayerPhysicsState,
  world: VoxelWorld,
  wasUnderground: boolean,
): void {
  let landed = applyHardBounds(state, wasUnderground);
  const g = SCRATCH_GRADIENT;

  // Resolve capsule against smooth trilinear scalar terrain density field (zero allocations)
  for (let iter = 0; iter < 3; iter += 1) {
    let pushed = false;
    const footD = world.sampleDensity(state.playerX, state.playerY, state.playerZ);
    if (footD > 0) {
      pushed = true;
      world.sampleGradientInto(state.playerX, state.playerY, state.playerZ, g);
      const push = footD * world.voxelSize * 0.72;
      state.playerX -= g.x * push;
      state.playerY -= g.y * push;
      state.playerZ -= g.z * push;
      if (-g.y > 0.42) {
        landed = true;
        if (state.velY < 0) state.velY = 0;
      }
    }

    for (let hi = 0; hi < RING_HEIGHTS.length; hi += 1) {
      const h = RING_HEIGHTS[hi] ?? 0.42;
      const py = state.playerY + h;
      for (let a = 0; a < RING_PROBE_COUNT; a += 1) {
        const px = state.playerX + (RING_OFFSETS_X[a] ?? 0);
        const pz = state.playerZ + (RING_OFFSETS_Z[a] ?? 0);
        const d = world.sampleDensity(px, py, pz);
        if (d > 0) {
          pushed = true;
          world.sampleGradientInto(px, py, pz, g);
          const push = Math.min(0.28, d * world.voxelSize * 0.55);
          state.playerX -= g.x * push;
          state.playerY -= g.y * push;
          state.playerZ -= g.z * push;
          if (h > 1.2 && -g.y < -0.5 && state.velY > 0) {
            state.velY = 0;
          }
        }
      }
    }

    if (!pushed) {
      break;
    }
  }

  // Re-apply hard bounds AFTER voxel push-out so corners/overhangs cannot push the player out of bounds
  if (applyHardBounds(state, wasUnderground)) {
    landed = true;
  }

  // Flat surrounding yard ground outside the dig pit (surface only — never teleport from underground!)
  if (
    !wasUnderground &&
    !world.isInsideDigZone(state.playerX, state.playerZ) &&
    state.playerY <= 0
  ) {
    state.playerY = 0;
    if (state.velY < 0) state.velY = 0;
    landed = true;
  }

  // Grounded check slightly beneath feet (including standing on shed roof)
  if (!landed && state.velY <= 0.1) {
    const onShedRoof =
      state.playerX >= SHED_MIN_X &&
      state.playerX < SHED_MAX_X &&
      state.playerZ > SHED_MIN_Z &&
      state.playerZ < SHED_MAX_Z &&
      state.playerY >= SHED_MAX_Y - 0.05 &&
      state.playerY <= SHED_MAX_Y + 0.08;
    if (onShedRoof) {
      landed = true;
    } else {
      const belowD = world.sampleDensity(state.playerX, state.playerY - 0.1, state.playerZ);
      if (belowD > -0.04) {
        landed = true;
      }
    }
  }

  state.grounded = landed;
}

export function stepPlayerPhysics(
  state: PlayerPhysicsState,
  world: VoxelWorld,
  dt: number,
  input: InputSnapshot,
  guarded: boolean,
  jetpack: JetpackTier,
): void {
  const sinY = Math.sin(state.yaw);
  const cosY = Math.cos(state.yaw);

  // Forward is -moveY (W / Stick Up is -1), Right is +moveX (D / Stick Right is +1)
  const forwardInput = -input.moveY;
  const strafeInput = input.moveX;
  let moveX = sinY * forwardInput + cosY * strafeInput;
  let moveZ = cosY * forwardInput - sinY * strafeInput;
  const moveMag = Math.hypot(moveX, moveZ);
  if (moveMag > 1) {
    moveX /= moveMag;
    moveZ /= moveMag;
  }

  const control = state.grounded ? 1 : PLAYER_AIR_CONTROL;
  const targetVx = moveX * PLAYER_WALK_SPEED;
  const targetVz = moveZ * PLAYER_WALK_SPEED;
  const blend = Math.min(1, dt * (state.grounded ? 14 : 6) * control);
  state.velX += (targetVx - state.velX) * blend;
  state.velZ += (targetVz - state.velZ) * blend;

  if (state.grounded && moveMag > 0.1) {
    state.walkPhase += dt * 9.5 * Math.min(1, moveMag);
  }

  // Jump (A / Space)
  if (!guarded && input.justPressed.actionPrimary && state.grounded) {
    state.velY = PLAYER_JUMP_SPEED;
    state.grounded = false;
    state.airborneTime = 0;
  }

  if (!state.grounded) {
    state.airborneTime += dt;
  } else {
    state.airborneTime = 0;
  }

  // Jetpack (LT / E) — dedicated trigger thrust while held
  state.jetpackActive = false;
  if (!guarded && input.held.triggerLeft && state.battery > 0) {
    const drain = jetpack.energyPerSec * dt;
    state.battery = Math.max(0, state.battery - drain);
    if (state.velY < jetpack.maxAscentSpeed) {
      state.velY = Math.min(jetpack.maxAscentSpeed, state.velY + jetpack.thrustAccel * dt);
    }
    state.grounded = false;
    state.jetpackActive = true;
  } else {
    state.velY = Math.max(-MAX_FALL_SPEED, state.velY - PLAYER_GRAVITY * dt);
  }

  // Integrate with dynamic substeps so fast jetpack/falls never tunnel through thin ledges
  const speed = Math.hypot(state.velX, state.velY, state.velZ);
  const substeps = Math.min(8, Math.max(1, Math.ceil((speed * dt) / (world.voxelSize * 0.45))));
  const subDt = dt / substeps;
  for (let s = 0; s < substeps; s += 1) {
    const wasUnderground = state.playerY < -0.35;
    state.playerX += state.velX * subDt;
    state.playerY += state.velY * subDt;
    state.playerZ += state.velZ * subDt;
    resolvePlayerCollision(state, world, wasUnderground);
  }
}
