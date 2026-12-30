import { describe, expect, it } from "vitest";
import { ChaseCameraOcclusion, type OccluderBox } from "./chaseCameraOcclusion.ts";
import { getWorldPines, getWorldRocks, PINE_CROWNS } from "./scenery.ts";
import type { WorldLayout } from "./types.ts";
import {
  computeVehicleChaseCameraPose,
  createWorldLayoutForOperation,
  sampleTerrainHeight,
  type VehicleChaseCameraPose,
} from "./worldData.ts";

const VEH = { x: 0, z: 20 };
const VEH_Y = sampleTerrainHeight(VEH.x, VEH.z);
const EMPTY_WORLD: WorldLayout = {
  ...createWorldLayoutForOperation("sludge-valley"),
  colliders: [],
  props: [],
  boulders: [],
};

function chasePose(yaw = 0, pitch = 0): VehicleChaseCameraPose {
  const out = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  const y = sampleTerrainHeight(VEH.x, VEH.z);
  return computeVehicleChaseCameraPose(150, VEH.x, y, VEH.z, yaw, pitch, out);
}

function slab(minZ: number, maxZ: number): OccluderBox {
  return { minX: -8, maxX: 8, minY: -20, maxY: 40, minZ, maxZ };
}

function rig(boxes: readonly OccluderBox[] = []): ChaseCameraOcclusion {
  const occlusion = new ChaseCameraOcclusion();
  occlusion.setWorld(EMPTY_WORLD, boxes);
  return occlusion;
}

function run(
  occlusion: ChaseCameraOcclusion,
  frames: number,
  dt = 1 / 60,
): { pose: VehicleChaseCameraPose; pulls: number[] } {
  const pulls: number[] = [];
  let pose = chasePose();
  for (let i = 0; i < frames; i += 1) {
    pose = chasePose();
    pulls.push(occlusion.update(dt, pose, VEH.x, VEH_Y, VEH.z, false));
  }
  return { pose, pulls };
}

describe("ChaseCameraOcclusion", () => {
  it("leaves an unobstructed camera exactly where the chase pose put it", () => {
    const free = chasePose();
    const { pose, pulls } = run(rig(), 3);
    expect(pulls.at(-1)).toBe(0);
    expect(pose).toEqual(free);
  });

  it("moves the camera in front of a wall between it and the vehicle", () => {
    const free = chasePose();
    const wall = slab(free.z + 1, free.z + 2);
    const { pose } = run(rig([wall]), 1);
    expect(pose.z).toBeGreaterThan(wall.maxZ);
    expect(pose.z).toBeLessThan(VEH.z - 3);
  });

  it("keeps the crosshair on the same world points, so turret aim stays true", () => {
    for (const [yaw, pitch] of [
      [0, 0],
      [0.7, -0.2],
      [-2.1, 0.2],
    ] as const) {
      const free = chasePose(yaw, pitch);
      const occlusion = rig([
        { ...slab(free.z - 3, free.z + 3), minX: free.x - 3, maxX: free.x + 3 },
      ]);
      const pose = chasePose(yaw, pitch);
      const pull = occlusion.update(1 / 60, pose, VEH.x, VEH_Y, VEH.z, false);
      expect(pull).toBeGreaterThan(3);
      // The simulation ignores aim hits nearer than 11.2 m, so the pulled camera never passes one.
      expect(pull).toBeLessThan(11.2);
      const dir = {
        x: Math.sin(free.yaw) * Math.cos(free.pitch),
        y: -Math.sin(free.pitch),
        z: Math.cos(free.yaw) * Math.cos(free.pitch),
      };
      for (const range of [11.2, 40, 120]) {
        const toX = free.x + dir.x * range - pose.x;
        const toY = free.y + dir.y * range - pose.y;
        const toZ = free.z + dir.z * range - pose.z;
        const len = Math.hypot(toX, toY, toZ);
        const cos = (toX * dir.x + toY * dir.y + toZ * dir.z) / len;
        expect(cos).toBeCloseTo(1, 9);
      }
      expect(pose.yaw).toBe(free.yaw);
      expect(pose.pitch).toBe(free.pitch);
    }
  });

  it("climbs over the roof when it has to come close, and still looks at the aim point", () => {
    const aimPoint = { x: 0, y: VEH_Y + 1, z: VEH.z + 30 };
    for (const pitch of [-0.4, 0, 0.24]) {
      const occlusion = rig([slab(-200, 200)]);
      const pose = chasePose(0, pitch);
      occlusion.update(1 / 60, pose, VEH.x, VEH_Y, VEH.z, false, aimPoint);
      const distance = Math.hypot(pose.x - VEH.x, pose.z - VEH.z);
      expect(distance).toBeGreaterThanOrEqual(1.29);
      // The tallest gun reaches 2.9 m
      expect(pose.y - VEH_Y).toBeGreaterThan(3.3);
      if (pitch >= 0) {
        const aimed = Math.atan2(pose.y - aimPoint.y, aimPoint.z - pose.z);
        expect(pose.pitch).toBeCloseTo(aimed, 9);
      }
    }
  });

  it("stays out of the Blast Gate with the nose or tail against it", () => {
    for (const operation of ["sludge-valley", "red-tide", "slob-blitz"] as const) {
      const layout = createWorldLayoutForOperation(operation);
      const gate = layout.colliders.find((box) => box.kind === "blast-gate");
      if (!gate) throw new Error("no gate");
      const occlusion = new ChaseCameraOcclusion();
      occlusion.setWorld(layout, []);
      const x = (gate.minX + gate.maxX) / 2;
      // The hull stops 2 m short of a wall. Looking back, the camera sits on the gate's side.
      const z = gate.minZ - 2;
      const y = sampleTerrainHeight(x, z);
      const walls = layout.colliders.filter((box) => box.maxZ > gate.minZ && box.minZ < gate.maxZ);
      for (let yaw = -Math.PI; yaw < Math.PI; yaw += 0.1) {
        const pose = computeVehicleChaseCameraPose(92, x, y, z, yaw, 0, chasePose());
        occlusion.snap();
        occlusion.update(1 / 60, pose, x, y, z, false);
        for (const box of walls) {
          const inside =
            pose.x > box.minX && pose.x < box.maxX && pose.z > box.minZ && pose.z < box.maxZ;
          expect(inside && pose.y < y + box.height, `${operation} yaw ${yaw.toFixed(1)}`).toBe(
            false,
          );
        }
      }
    }
  });

  it("never eases through the gate while the turret whips round", () => {
    const layout = createWorldLayoutForOperation("sludge-valley");
    const gate = layout.colliders.find((box) => box.kind === "blast-gate");
    if (!gate) throw new Error("no gate");
    const occlusion = new ChaseCameraOcclusion();
    occlusion.setWorld(layout, []);
    const x = (gate.minX + gate.maxX) / 2;
    const z = gate.minZ - 2;
    const y = sampleTerrainHeight(x, z);
    for (let i = 0; i < 180; i += 1) {
      const pose = computeVehicleChaseCameraPose(92, x, y, z, i * 0.13, 0, chasePose());
      occlusion.update(1 / 60, pose, x, y, z, false);
      expect(pose.z > gate.minZ && pose.z < gate.maxZ && pose.y < y + gate.height).toBe(false);
    }
  });

  it("eases in and out instead of cutting, and holds briefly before letting go", () => {
    const free = chasePose();
    const occlusion = rig();
    run(occlusion, 2);
    occlusion.setWorld(EMPTY_WORLD, [slab(free.z + 1, free.z + 2)]);
    const pullIn = run(occlusion, 40).pulls;
    const settled = pullIn.at(-1) ?? 0;
    expect(pullIn[0]).toBeGreaterThan(0);
    expect(pullIn[0]).toBeLessThan(settled * 0.5);

    occlusion.setWorld(EMPTY_WORLD, []);
    const release = run(occlusion, 240).pulls;
    expect(release[10]).toBeCloseTo(settled, 6);
    expect(release[40]).toBeLessThan(settled);
    for (let i = 1; i < release.length; i += 1) {
      expect((release[i - 1] ?? 0) - (release[i] ?? 0)).toBeLessThan(settled * 0.06);
    }
    expect(release.at(-1)).toBeLessThan(0.05);
  });

  it("holds still while paused and snaps after a camera cut", () => {
    const free = chasePose();
    const occlusion = rig();
    run(occlusion, 2);
    occlusion.setWorld(EMPTY_WORLD, [slab(free.z + 1, free.z + 2)]);
    expect(run(occlusion, 3, 0).pulls.at(-1)).toBe(0);
    occlusion.snap();
    const { pulls } = run(occlusion, 2);
    expect(pulls[0]).toBeGreaterThan(1);
    expect(pulls[1]).toBeCloseTo(pulls[0] ?? 0, 6);
  });

  it("treats the blast gate as solid only while it is closed", () => {
    const free = chasePose();
    const world: WorldLayout = {
      ...EMPTY_WORLD,
      colliders: [
        {
          id: "gate",
          kind: "blast-gate",
          minX: -8,
          maxX: 8,
          minZ: free.z + 1,
          maxZ: free.z + 2,
          height: 20,
        },
      ],
    };
    const occlusion = new ChaseCameraOcclusion();
    occlusion.setWorld(world, []);
    expect(occlusion.update(1 / 60, chasePose(), VEH.x, VEH_Y, VEH.z, false)).toBeGreaterThan(1);
    occlusion.snap();
    expect(occlusion.update(1 / 60, chasePose(), VEH.x, VEH_Y, VEH.z, true)).toBe(0);
  });

  it("ends up in no tree or rock of the real maps, from any side", () => {
    for (const operation of ["sludge-valley", "red-tide", "slob-blitz"] as const) {
      const layout = createWorldLayoutForOperation(operation);
      const occlusion = new ChaseCameraOcclusion();
      occlusion.setWorld(layout, []);
      let pulled = 0;
      for (const pine of getWorldPines(layout)) {
        if (Math.max(Math.abs(pine.x), Math.abs(pine.z)) > 80) continue;
        const crown = PINE_CROWNS[pine.model];
        const root = sampleTerrainHeight(pine.x, pine.z) - pine.sink;
        for (let yaw = 0; yaw < 6.2; yaw += 0.4) {
          // Drive away from the tree so that the free camera would sit in its middle
          const x = pine.x + Math.sin(yaw) * 8.5;
          const z = pine.z + Math.cos(yaw) * 8.5;
          const y = sampleTerrainHeight(x, z);
          const pose = computeVehicleChaseCameraPose(92, x, y, z, yaw, 0, chasePose());
          occlusion.snap();
          pulled += Number(occlusion.update(1 / 60, pose, x, y, z, true) > 0.5);
          const up = pose.y - root;
          const bottom = crown.bottomY * pine.height;
          const top = crown.topY * pine.height;
          const width = crown.radius * pine.width * Math.min(1, (top - up) / (top - bottom));
          const away = Math.hypot(pose.x - pine.x, pose.z - pine.z);
          if (up > bottom && up < top) expect(away).toBeGreaterThan(width - 0.6);
          expect(away).toBeGreaterThan(pine.trunkRadius * 0.7);
        }
      }
      expect(pulled, operation).toBeGreaterThan(20);
      for (const rock of getWorldRocks(layout)) {
        for (let yaw = 0; yaw < 6.2; yaw += 0.4) {
          const x = rock.x + Math.sin(yaw) * 10;
          const z = rock.z + Math.cos(yaw) * 10;
          const y = sampleTerrainHeight(x, z);
          const pose = computeVehicleChaseCameraPose(92, x, y, z, yaw, 0, chasePose());
          occlusion.snap();
          occlusion.update(1 / 60, pose, x, y, z, true);
          const top = sampleTerrainHeight(rock.x, rock.z) + rock.solidHeight;
          const away = Math.hypot(pose.x - rock.x, pose.z - rock.z);
          expect(pose.y > top || away > Math.min(rock.solidX, rock.solidZ)).toBe(true);
        }
      }
    }
  });

  it("stays out of the boughs while parked right beside a tree, whatever way it aims", () => {
    for (const operation of ["red-tide", "slob-blitz"] as const) {
      const layout = createWorldLayoutForOperation(operation);
      const occlusion = new ChaseCameraOcclusion();
      occlusion.setWorld(layout, []);
      let checked = 0;
      let inside = 0;
      for (const pine of getWorldPines(layout)) {
        if (Math.max(Math.abs(pine.x), Math.abs(pine.z)) > 60) continue;
        const crown = PINE_CROWNS[pine.model];
        const bottom =
          sampleTerrainHeight(pine.x, pine.z) - pine.sink + crown.bottomY * pine.height;
        const top = bottom + (crown.topY - crown.bottomY) * pine.height;
        const x = pine.x + pine.trunkRadius + 2.1;
        const y = sampleTerrainHeight(x, pine.z);
        for (let yaw = 0; yaw < 6.2; yaw += 0.2) {
          const pose = computeVehicleChaseCameraPose(92, x, y, pine.z, yaw, 0, chasePose());
          const aim = { x: x + Math.sin(yaw) * 40, y: y + 1, z: pine.z + Math.cos(yaw) * 40 };
          occlusion.snap();
          occlusion.update(1 / 60, pose, x, y, pine.z, true, aim);
          const width = (crown.radius * pine.width * (top - pose.y)) / (top - bottom);
          const away = Math.hypot(pose.x - pine.x, pose.z - pine.z);
          checked += 1;
          inside += Number(pose.y > bottom && pose.y < top && away < width - 0.35);
          const look = Math.atan2(aim.x - pose.x, aim.z - pose.z) - pose.yaw;
          expect(Math.abs(Math.atan2(Math.sin(look), Math.cos(look)))).toBeLessThan(0.02);
        }
      }
      expect(checked).toBeGreaterThan(300);
      expect(inside / checked, operation).toBeLessThan(0.01);
    }
  });

  it("gets out of the boss when he stands on the camera", () => {
    const free = chasePose();
    const boss = { x: free.x, z: free.z + 1, radius: 1.9, topY: free.y + 1 };
    const pose = chasePose();
    rig().update(1 / 60, pose, VEH.x, VEH_Y, VEH.z, false, null, boss);
    expect(Math.hypot(pose.x - boss.x, pose.z - boss.z)).toBeGreaterThan(1.9);
  });
});
