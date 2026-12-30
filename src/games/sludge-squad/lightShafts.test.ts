import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it } from "vitest";
import { LightShaftBatch, lightShaftFade, writeLightShaftMatrix } from "./lightShafts.ts";

const SUN = { x: -0.48, y: -0.68, z: 0.55 };
const SHAFT = { x: 10, y: 9, z: 20, width: 4, length: 24 };

describe("light shafts", () => {
  let engine: NullEngine | null = null;

  afterEach(() => {
    engine?.dispose();
    engine = null;
  });

  it("is invisible within arm's reach, brightest at mid range and gone far away", () => {
    expect(lightShaftFade(0)).toBe(0);
    expect(lightShaftFade(8)).toBe(0);
    expect(lightShaftFade(40)).toBe(1);
    expect(lightShaftFade(120)).toBe(0);
  });

  it("turns its face to the camera from every side while staying on the light's axis", () => {
    const len = Math.hypot(SUN.x, SUN.y, SUN.z);
    const axis = { x: -SUN.x / len, y: -SUN.y / len, z: -SUN.z / len };
    const m = new Float32Array(16);
    for (const [cx, cz] of [
      [40, 20],
      [10, -20],
      [-25, 50],
      [14, 60],
    ] as const) {
      writeLightShaftMatrix(m, 0, SHAFT, axis, cx, 2, cz);
      const at = (i: number): number => m[i] ?? 0;
      const view = [cx - SHAFT.x, 2 - SHAFT.y, cz - SHAFT.z] as const;
      // The plane's width runs across the line of sight, so the beam is never seen edge-on
      const across = at(0) * view[0] + at(1) * view[1] + at(2) * view[2];
      expect(across).toBeCloseTo(0, 3);
      expect(Math.hypot(at(0), at(1), at(2))).toBeCloseTo(SHAFT.width, 3);
      expect(at(4) / SHAFT.length).toBeCloseTo(axis.x, 4);
      expect(at(5) / SHAFT.length).toBeCloseTo(axis.y, 4);
    }
  });

  it("measures the fade from the beam, not from its centre", () => {
    const m = new Float32Array(16);
    const tall = { ...SHAFT, length: 80 };
    const up = { x: 0, y: 1, z: 0 };
    expect(writeLightShaftMatrix(m, 0, tall, up, 10, -28, 20)).toBe(0);
  });

  it("hides the draw call when the camera stands in the only shaft", () => {
    engine = new NullEngine();
    const scene = new Scene(engine);
    const batch = new LightShaftBatch(CreatePlane("shafts", {}, scene), [SHAFT], SUN);
    batch.update(10, 9, 20);
    expect(batch.mesh.isVisible).toBe(false);
    batch.update(10, 4, -20);
    expect(batch.mesh.isVisible).toBe(true);
    expect(batch.mesh.applyFog).toBe(false);
    expect(batch.mesh.thinInstanceCount).toBe(1);
  });
});
