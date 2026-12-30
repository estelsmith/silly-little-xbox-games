import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it } from "vitest";
import {
  buildLumpVertexData,
  nearCameraFade,
  pinSortCenterToEye,
  SpriteBatch,
} from "./entitiesVfx.ts";

function withBatch(
  kind: "goo" | "spark",
  capacity: number,
  run: (batch: SpriteBatch, scene: Scene) => void,
): void {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const batch = new SpriteBatch(
    scene,
    "test",
    kind,
    capacity,
    new TransformNode("root", scene),
    null,
  );
  try {
    run(batch, scene);
  } finally {
    batch.dispose();
    scene.dispose();
    engine.dispose();
  }
}

/** Adds one white sprite at `z` metres straight ahead of a camera at the origin. */
function pushAt(batch: SpriteBatch, z: number, width: number, length: number): boolean {
  return batch.push(0, 0, z, width, 0, 1, 0, length, 0, 0, 0, 0, 1, 1, 1, 1);
}

describe("sprite batches", () => {
  it("caps sparks and blood to a share of the screen near the lens and leaves far ones alone", () => {
    for (const kind of ["spark", "goo"] as const) {
      withBatch(kind, 4, (batch) => {
        batch.begin(Vector3.Zero());
        expect(pushAt(batch, 1.5, 6, 6)).toBe(true);
        expect(pushAt(batch, 60, 0.4, 0.4)).toBe(true);
        const nearWidth = batch.data[3] ?? 0;
        const nearLength = batch.data[7] ?? 0;
        expect(nearWidth).toBeLessThan(0.8);
        expect(nearLength).toBeLessThan(1.2);
        expect(batch.data[16 + 3]).toBeCloseTo(0.4, 5);
        expect(batch.data[16 + 7]).toBeCloseTo(0.4, 5);
      });
    }
  });

  it("drops sprites touching the lens", () => {
    withBatch("goo", 4, (batch) => {
      batch.begin(Vector3.Zero());
      expect(pushAt(batch, 0.05, 1, 0)).toBe(false);
      expect(batch.activeCount).toBe(0);
    });
    expect(nearCameraFade(0.05)).toBe(0);
    expect(nearCameraFade(5)).toBe(1);
  });

  it("refuses sprites past its capacity and switches its mesh off when empty", () => {
    withBatch("spark", 2, (batch) => {
      batch.begin(Vector3.Zero());
      expect(pushAt(batch, 9, 0.1, 0.1)).toBe(true);
      expect(pushAt(batch, 9, 0.1, 0.1)).toBe(true);
      expect(pushAt(batch, 9, 0.1, 0.1)).toBe(false);
      batch.commit();
      expect(batch.mesh.isEnabled()).toBe(true);
      expect(batch.mesh.thinInstanceCount).toBe(2);
      batch.clear();
      expect(batch.mesh.isEnabled()).toBe(false);
    });
  });

  it("sorts pinned batches nearer than any ground surface, in the order given", () => {
    withBatch("goo", 1, (smoke, scene) => {
      const blood = new SpriteBatch(scene, "blood", "goo", 1, new TransformNode("r", scene), null);
      const eye = new Vector3(4, 2, 30);
      pinSortCenterToEye(smoke.mesh, eye, 2);
      pinSortCenterToEye(blood.mesh, eye, 1);
      scene.meshes.forEach((mesh) => mesh.computeWorldMatrix());
      const distanceOf = (batch: SpriteBatch): number =>
        Vector3.Distance(batch.mesh.getBoundingInfo().boundingSphere.centerWorld, eye);
      expect(distanceOf(smoke)).toBeLessThan(0.5);
      expect(distanceOf(blood)).toBeLessThan(distanceOf(smoke));
      blood.dispose();
    });
  });
});

describe("lump meshes", () => {
  const colorAt = (_crevice: number, noise: number, out: Color3): void => {
    out.set(noise, 0, 0);
  };
  const radii = (creaseDepth?: number): number[] => {
    const data = buildLumpVertexData({
      seed: 7,
      subdivisions: 3,
      roughness: 0.6,
      frequency: 1.7,
      ...(creaseDepth === undefined ? {} : { creaseDepth }),
      colorAt,
    });
    const p = Array.from(data.positions ?? []);
    const out: number[] = [];
    for (let i = 0; i < p.length; i += 3) {
      out.push(Math.hypot(p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? 0));
    }
    return out;
  };

  it("is an irregular lump, not a sphere", () => {
    const r = radii();
    expect(Math.max(...r) / Math.min(...r)).toBeGreaterThan(1.5);
  });

  it("gets smoother, runnier lobes with shallow creases", () => {
    const faceJump = (creaseDepth: number): number => {
      const data = buildLumpVertexData({
        seed: 7,
        subdivisions: 3,
        roughness: 0.6,
        frequency: 1.7,
        creaseDepth,
        colorAt,
      });
      const r = radii(creaseDepth);
      const idx = Array.from(data.indices ?? []);
      let sum = 0;
      for (let i = 0; i < idx.length; i += 3) {
        sum += Math.abs((r[idx[i] ?? 0] ?? 0) - (r[idx[i + 1] ?? 0] ?? 0));
      }
      return sum / (idx.length / 3);
    };
    expect(faceJump(0.07)).toBeLessThan(faceJump(0.45) * 0.8);
  });
});
