import { getWorldPines, getWorldRocks, PINE_CROWNS } from "./scenery.ts";
import type { Vec3Like, WorldLayout } from "./types.ts";
import { sampleTerrainHeight, type VehicleChaseCameraPose } from "./worldData.ts";

/** Clearance kept between the camera and any occluder, also the near-plane safety margin. */
const OCCLUDER_MARGIN_M = 0.45;
/**
 * Closest the camera may get to the vehicle centre, measured on the ground. The hull stops 2 m from a
 * wall, so with the margin above this is what it takes to stay out of the Blast Gate it is winching.
 */
const MIN_FOLLOW_DISTANCE_M = 1.3;
/** Nearer than this the camera would sit in the bed, so it climbs over the roof and gun instead. */
const CLIMB_START_DISTANCE_M = 3.4;
const CLIMB_FULL_DISTANCE_M = 2.4;
const ROOF_CLEARANCE_M = 3.35;
const MAX_CLIMB_PITCH = 1.25;
const PULL_IN_RATE = 16;
const RELEASE_RATE = 2.6;
/** Holding the pull briefly stops the camera pumping between closely spaced trees. */
const RELEASE_HOLD_SEC = 0.25;
const NEAR_PLANE_M = 0.12;
const CROWN_MARCH_STEP_M = 0.3;
/** A vehicle parked under a sapling leaves no clear spot on the view ray: step out of the boughs sideways. */
const CROWN_SIDESTEP_CLEARANCE_M = 0.2;
const MAX_CROWN_SIDESTEP_M = 1.5;
/** Further than any vehicle drives in one frame: the vehicle was teleported or respawned. */
const TELEPORT_DISTANCE_M = 5;
const FLOATS_PER_BOX = 6;
/** x, z at the lowest branch, lean per metre of height in x and z, bottom y, top y, radius at the bottom. */
const FLOATS_PER_CROWN = 7;

export interface OccluderBox {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/** A living creature large enough to swallow the camera, as an upright cylinder. */
export interface MovingOccluder {
  x: number;
  z: number;
  radius: number;
  topY: number;
}

/**
 * Pulls the vehicle chase camera forward past whatever would block it.
 *
 * The camera slides along its own view ray. Turret aim is resolved in the simulation from the
 * un-occluded chase pose along that same ray, so the crosshair keeps covering the same world point
 * however far the camera has been pulled in. Only when it ends up on top of the vehicle does it leave
 * the ray, straight up, and then it is pitched back onto the simulation's aim point.
 */
export class ChaseCameraOcclusion {
  private crowns = new Float32Array(0);
  private crownCount = 0;
  private boxes = new Float32Array(0);
  private gateBoxStart = 0;
  private boxCount = 0;
  private pull = 0;
  private holdSec = 0;
  private snapNext = true;
  private lastVehX = 0;
  private lastVehZ = 0;

  public get currentPull(): number {
    return this.pull;
  }

  /** The next update jumps straight to the needed pull instead of easing. */
  public snap(): void {
    this.snapNext = true;
  }

  public setWorld(layout: WorldLayout, extraBoxes: readonly OccluderBox[]): void {
    const solid: number[] = [];
    const gates: number[] = [];
    for (const c of layout.colliders) {
      const ground = sampleTerrainHeight((c.minX + c.maxX) * 0.5, (c.minZ + c.maxZ) * 0.5);
      const top = c.topY ?? ground + c.height;
      const target = c.kind === "blast-gate" ? gates : solid;
      target.push(c.minX, c.maxX, ground - 2.5, top, c.minZ, c.maxZ);
    }
    for (const p of layout.props) {
      if (p.kind !== "floodlight") {
        continue;
      }
      const ground = sampleTerrainHeight(p.x, p.z);
      solid.push(p.x - 0.35, p.x + 0.35, ground, ground + 8.8, p.z - 0.35, p.z + 0.35);
    }
    const crowns: number[] = [];
    for (const pine of getWorldPines(layout)) {
      const root = sampleTerrainHeight(pine.x, pine.z) - pine.sink;
      const crown = PINE_CROWNS[pine.model];
      const bottom = crown.bottomY * pine.height;
      const half = pine.trunkRadius * 0.7;
      solid.push(
        pine.x - half,
        pine.x + half,
        root,
        root + bottom + 1,
        pine.z - half,
        pine.z + half,
      );
      // Where the tilted trunk goes per metre of height, turned by the tree's yaw
      const upX = -Math.tan(pine.tiltZ);
      const upZ = Math.tan(pine.tiltX);
      const leanX = upX * Math.cos(pine.yaw) + upZ * Math.sin(pine.yaw);
      const leanZ = upZ * Math.cos(pine.yaw) - upX * Math.sin(pine.yaw);
      crowns.push(
        pine.x + leanX * bottom,
        pine.z + leanZ * bottom,
        leanX,
        leanZ,
        root + bottom,
        root + crown.topY * pine.height,
        crown.radius * pine.width,
      );
    }
    this.crowns = new Float32Array(crowns);
    this.crownCount = crowns.length / FLOATS_PER_CROWN;
    for (const rock of getWorldRocks(layout)) {
      const cos = Math.abs(Math.cos(rock.yaw));
      const sin = Math.abs(Math.sin(rock.yaw));
      const round = rock.shape === "cliff";
      const halfX = round ? rock.solidX : cos * rock.solidX + sin * rock.solidZ;
      const halfZ = round ? rock.solidZ : sin * rock.solidX + cos * rock.solidZ;
      const ground = sampleTerrainHeight(rock.x, rock.z);
      solid.push(
        rock.x - halfX,
        rock.x + halfX,
        ground - 1,
        ground + rock.solidHeight,
        rock.z - halfZ,
        rock.z + halfZ,
      );
    }
    for (const b of layout.boulders) {
      const r = b.colliderRadius;
      const ground = sampleTerrainHeight(b.x, b.z);
      solid.push(b.x - r, b.x + r, ground, ground + b.scaleY * 1.1, b.z - r, b.z + r);
    }
    for (const box of extraBoxes) {
      solid.push(box.minX, box.maxX, box.minY, box.maxY, box.minZ, box.maxZ);
    }
    this.gateBoxStart = solid.length / FLOATS_PER_BOX;
    this.boxes = new Float32Array([...solid, ...gates]);
    this.boxCount = this.boxes.length / FLOATS_PER_BOX;
  }

  /**
   * Slides `pose` forward along its view ray and returns the distance moved. `aimPoint` is the world
   * point under the simulation's crosshair.
   */
  public update(
    dtSec: number,
    pose: VehicleChaseCameraPose,
    vehX: number,
    vehY: number,
    vehZ: number,
    blastGateOpen: boolean,
    aimPoint: Vec3Like | null = null,
    creature: MovingOccluder | null = null,
  ): number {
    const cosP = Math.cos(pose.pitch);
    const dx = Math.sin(pose.yaw) * cosP;
    const dy = -Math.sin(pose.pitch);
    const dz = Math.cos(pose.yaw) * cosP;
    const follow = Math.hypot(vehX - pose.x, vehZ - pose.z);
    const maxPull = Math.max(0, (follow - MIN_FOLLOW_DISTANCE_M) / Math.max(0.5, cosP));
    let needed = this.computeNeededPull(pose, dx, dy, dz, maxPull, blastGateOpen);
    if (creature && pose.y + Math.min(0, dy * maxPull) < creature.topY + OCCLUDER_MARGIN_M) {
      needed = Math.min(maxPull, Math.max(needed, cylinderExit(creature, pose, dx, dz, maxPull)));
    }

    const teleported = Math.hypot(vehX - this.lastVehX, vehZ - this.lastVehZ) > TELEPORT_DISTANCE_M;
    this.lastVehX = vehX;
    this.lastVehZ = vehZ;

    if (this.snapNext || teleported) {
      this.pull = needed;
      this.holdSec = 0;
      this.snapNext = false;
    } else if (dtSec <= 0) {
      // Paused or frozen: keep the current framing.
    } else if (needed > 0 && needed >= this.pull) {
      this.pull += (needed - this.pull) * (1 - Math.exp(-PULL_IN_RATE * dtSec));
      this.holdSec = RELEASE_HOLD_SEC;
      // A quick turn of the turret can swing the camera into a wall faster than the pull eases
      const at = this.pull;
      if (this.isInsideBox(pose.x + dx * at, pose.y + dy * at, pose.z + dz * at, blastGateOpen)) {
        this.pull = needed;
      }
    } else if (this.holdSec > 0) {
      this.holdSec -= dtSec;
    } else {
      this.pull += (needed - this.pull) * (1 - Math.exp(-RELEASE_RATE * dtSec));
    }
    this.pull = Math.min(this.pull, maxPull);
    pose.x += dx * this.pull;
    pose.y += dy * this.pull;
    pose.z += dz * this.pull;
    if (this.pull > 0) {
      climbOverRoof(pose, vehX, vehY, vehZ, aimPoint);
      this.stepOutOfCrowns(pose, aimPoint);
    }
    return this.pull;
  }

  /** Catches what the pull cannot: boughs over the vehicle itself, and the frames while the pull eases in. */
  private stepOutOfCrowns(pose: VehicleChaseCameraPose, aimPoint: Vec3Like | null): void {
    const c = this.crowns;
    let budget = MAX_CROWN_SIDESTEP_M;
    let moved = false;
    for (let o = 0; o < c.length && budget > 0; o += FLOATS_PER_CROWN) {
      const bottom = c[o + 4] ?? 0;
      const top = c[o + 5] ?? 0;
      const radius = c[o + 6] ?? 0;
      const up = pose.y - bottom;
      if (up < -CROWN_SIDESTEP_CLEARANCE_M || pose.y > top) {
        continue;
      }
      const offX = pose.x - (c[o] ?? 0) - (c[o + 2] ?? 0) * up;
      const offZ = pose.z - (c[o + 1] ?? 0) - (c[o + 3] ?? 0) * up;
      const r =
        radius * Math.min(1, (top - pose.y) / Math.max(0.1, top - bottom)) +
        CROWN_SIDESTEP_CLEARANCE_M;
      const dist = Math.hypot(offX, offZ);
      if (dist >= r || dist < 1e-3) {
        continue;
      }
      const push = Math.min(r - dist, budget);
      budget -= push;
      pose.x += (offX / dist) * push;
      pose.z += (offZ / dist) * push;
      moved = true;
    }
    if (moved && aimPoint) {
      const ax = aimPoint.x - pose.x;
      const az = aimPoint.z - pose.z;
      const flat = Math.hypot(ax, az);
      if (flat > 1) {
        pose.yaw = Math.atan2(ax, az);
        pose.pitch = Math.min(MAX_CLIMB_PITCH, Math.atan2(pose.y - aimPoint.y, flat));
      }
    }
  }

  private isInsideBox(x: number, y: number, z: number, blastGateOpen: boolean): boolean {
    const b = this.boxes;
    const end = (blastGateOpen ? this.gateBoxStart : this.boxCount) * FLOATS_PER_BOX;
    for (let o = 0; o < end; o += FLOATS_PER_BOX) {
      if (
        x > (b[o] ?? 0) - NEAR_PLANE_M &&
        x < (b[o + 1] ?? 0) + NEAR_PLANE_M &&
        y > (b[o + 2] ?? 0) &&
        y < (b[o + 3] ?? 0) + NEAR_PLANE_M &&
        z > (b[o + 4] ?? 0) - NEAR_PLANE_M &&
        z < (b[o + 5] ?? 0) + NEAR_PLANE_M
      ) {
        return true;
      }
    }
    return false;
  }

  private computeNeededPull(
    pose: VehicleChaseCameraPose,
    dx: number,
    dy: number,
    dz: number,
    maxPull: number,
    blastGateOpen: boolean,
  ): number {
    let needed = 0;
    const boxEnd = blastGateOpen ? this.gateBoxStart : this.boxCount;
    const b = this.boxes;
    const m = OCCLUDER_MARGIN_M;
    for (let i = 0; i < boxEnd; i += 1) {
      const o = i * FLOATS_PER_BOX;
      const minX = (b[o] ?? 0) - m - pose.x;
      const maxX = (b[o + 1] ?? 0) + m - pose.x;
      const minZ = (b[o + 4] ?? 0) - m - pose.z;
      const maxZ = (b[o + 5] ?? 0) + m - pose.z;
      if (minX > maxPull || maxX < -maxPull || minZ > maxPull || maxZ < -maxPull) {
        continue;
      }
      const exit = segmentBoxExit(
        dx,
        dy,
        dz,
        minX,
        maxX,
        (b[o + 2] ?? 0) - m - pose.y,
        (b[o + 3] ?? 0) + m - pose.y,
        minZ,
        maxZ,
        maxPull,
      );
      if (exit > needed) {
        needed = exit;
      }
    }
    for (let i = 0; i < this.crownCount; i += 1) {
      needed = marchCrown(this.crowns, i * FLOATS_PER_CROWN, pose, dx, dy, dz, needed, maxPull);
    }
    return Math.min(needed, maxPull);
  }
}

/** Distance at which the segment leaves the box (relative to its origin), or 0 when it misses. */
function segmentBoxExit(
  dx: number,
  dy: number,
  dz: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  maxDist: number,
): number {
  const ix = 1 / (Math.abs(dx) < 1e-6 ? 1e-6 : dx);
  const iy = 1 / (Math.abs(dy) < 1e-6 ? 1e-6 : dy);
  const iz = 1 / (Math.abs(dz) < 1e-6 ? 1e-6 : dz);
  const near = Math.max(
    Math.min(minX * ix, maxX * ix),
    Math.min(minY * iy, maxY * iy),
    Math.min(minZ * iz, maxZ * iz),
  );
  const far = Math.min(
    Math.max(minX * ix, maxX * ix),
    Math.max(minY * iy, maxY * iy),
    Math.max(minZ * iz, maxZ * iz),
  );
  return near <= far && far > 0 && near < maxDist ? Math.min(far, maxDist) : 0;
}

/** Distance at which the flat ray leaves the creature's circle, or 0 when it misses it. */
function cylinderExit(
  creature: MovingOccluder,
  pose: VehicleChaseCameraPose,
  dx: number,
  dz: number,
  maxPull: number,
): number {
  const r = creature.radius + OCCLUDER_MARGIN_M;
  const px = pose.x - creature.x;
  const pz = pose.z - creature.z;
  const a = Math.max(1e-6, dx * dx + dz * dz);
  const half = px * dx + pz * dz;
  const disc = half * half - a * (px * px + pz * pz - r * r);
  if (disc <= 0) {
    return 0;
  }
  const root = Math.sqrt(disc);
  const far = (-half + root) / a;
  return far > 0 && (-half - root) / a < maxPull ? far : 0;
}

function climbOverRoof(
  pose: VehicleChaseCameraPose,
  vehX: number,
  vehY: number,
  vehZ: number,
  aimPoint: Vec3Like | null,
): void {
  const distance = Math.hypot(vehX - pose.x, vehZ - pose.z);
  const roofY = vehY + ROOF_CLEARANCE_M;
  if (distance >= CLIMB_START_DISTANCE_M || pose.y >= roofY) {
    return;
  }
  const t = Math.min(
    1,
    (CLIMB_START_DISTANCE_M - distance) / (CLIMB_START_DISTANCE_M - CLIMB_FULL_DISTANCE_M),
  );
  pose.y += (roofY - pose.y) * t;
  if (aimPoint) {
    const ahead =
      (aimPoint.x - pose.x) * Math.sin(pose.yaw) + (aimPoint.z - pose.z) * Math.cos(pose.yaw);
    pose.pitch = Math.min(MAX_CLIMB_PITCH, Math.atan2(pose.y - aimPoint.y, Math.max(0.1, ahead)));
  }
}

function marchCrown(
  crowns: Float32Array,
  o: number,
  pose: VehicleChaseCameraPose,
  dx: number,
  dy: number,
  dz: number,
  neededSoFar: number,
  maxPull: number,
): number {
  const cx = (crowns[o] ?? 0) - pose.x;
  const cz = (crowns[o + 1] ?? 0) - pose.z;
  const radius = crowns[o + 6] ?? 0;
  const reach = maxPull + radius + 2;
  if (cx > reach || cx < -reach || cz > reach || cz < -reach) {
    return neededSoFar;
  }
  const bottom = (crowns[o + 4] ?? 0) - pose.y;
  const top = (crowns[o + 5] ?? 0) - pose.y;
  // Walk back from the far end: the first point still inside the cone is the exit.
  for (let t = maxPull; t > neededSoFar; t -= CROWN_MARCH_STEP_M) {
    if (!insideCrown(crowns, o, cx, cz, bottom, top, radius, dx * t, dy * t, dz * t)) {
      continue;
    }
    let lo = t;
    let hi = Math.min(maxPull, t + CROWN_MARCH_STEP_M);
    for (let k = 0; k < 5; k += 1) {
      const mid = (lo + hi) * 0.5;
      if (insideCrown(crowns, o, cx, cz, bottom, top, radius, dx * mid, dy * mid, dz * mid)) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    return hi;
  }
  return neededSoFar;
}

function insideCrown(
  crowns: Float32Array,
  o: number,
  cx: number,
  cz: number,
  bottom: number,
  top: number,
  radius: number,
  x: number,
  y: number,
  z: number,
): boolean {
  if (y < bottom - OCCLUDER_MARGIN_M || y > top) {
    return false;
  }
  const up = y - bottom;
  const r = radius * Math.min(1, (top - y) / Math.max(0.1, top - bottom)) + OCCLUDER_MARGIN_M;
  const ox = x - cx - (crowns[o + 2] ?? 0) * up;
  const oz = z - cz - (crowns[o + 3] ?? 0) * up;
  return ox * ox + oz * oz < r * r;
}
